// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { mockObservatoryApi } from "@/test/mockObservatoryApi";
import { CurrentRootProvider } from "./CurrentRootProvider";
import { ObservatoryBottomBar } from "./ObservatoryBottomBar";

mockObservatoryApi();

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("ObservatoryBottomBar", () => {
  it("ends with a link back to Parallax, set apart by a divider", () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/observatory?root=1"]}>
          <CurrentRootProvider>
            <ObservatoryBottomBar onOpenSearch={() => {}} />
          </CurrentRootProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const link = screen.getByRole("link", { name: "Parallax" });
    expect(link.getAttribute("href")).toBe("/");
    const items = screen.getByRole("navigation").children;
    expect(items).toHaveLength(5);
    expect(items[4]).toBe(link);
    expect(link.classList.contains("border-l")).toBe(true);
    expect(link.querySelector("svg text")?.textContent).toBe("P");
  });
});
