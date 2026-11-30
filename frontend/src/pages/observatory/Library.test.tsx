// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { CurrentRootProvider } from "@/components/observatory/CurrentRootProvider";
import { mockObservatoryApi } from "@/test/mockObservatoryApi";
import { Library } from "./Library";

mockObservatoryApi();

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(cleanup);

function Loc() {
  const { pathname, search } = useLocation();
  return <output data-testid="loc">{pathname + search}</output>;
}

function renderAt(url: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <Loc />
        <CurrentRootProvider>
          <Routes>
            <Route path="/observatory" element={<Library />} />
            <Route path="/observatory/folders" element={<p>folders page</p>} />
          </Routes>
        </CurrentRootProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Library landing", () => {
  it("sends an old ?path= link to Folders, keeping every param", () => {
    renderAt("/observatory?root=2&path=Travel&open=x.jpg&focus=y.jpg");
    expect(screen.getByTestId("loc").textContent).toBe(
      "/observatory/folders?root=2&path=Travel&open=x.jpg&focus=y.jpg",
    );
  });

  it("keeps the bare landing, with or without ?open=, and shows the choose-a-folder state", async () => {
    renderAt("/observatory?root=2&open=Travel%2Fa.jpg");
    expect(screen.getByTestId("loc").textContent).toBe("/observatory?root=2&open=Travel%2Fa.jpg");
    expect(await screen.findByText("Choose your media folder")).toBeTruthy();
  });
});
