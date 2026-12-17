// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      getShow: vi.fn(),
      deleteShowSource: vi.fn(),
    },
  };
});
vi.mock("@/hooks/useIsDesktop", () => ({ useIsDesktop: () => true }));
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => () => Promise.resolve(true) }));

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

import { api } from "@/lib/api";
import { CustomShow } from "./CustomShow";

afterEach(cleanup);

const withSource = {
  id: 4,
  name: "Alpha",
  folder: "/shows/Alpha",
  episode_order: "playlist" as const,
  write_metadata: true,
  created_at: null,
  sources: [
    {
      id: 9,
      show_id: 4,
      position: 0,
      url: "https://y/a",
      kind: "playlist" as const,
      title: "Part One",
      season_rule: "fixed" as const,
      season_number: 1,
      hold_for_review: false,
      include_shorts: false,
      include_live: false,
      first_sync_mode: "all" as const,
      first_sync_value: null,
      first_synced_at: null,
    },
  ],
};

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/custom-shows/4"]}>
        <Routes>
          <Route path="/custom-shows/:id" element={<CustomShow />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("CustomShow", () => {
  it("shows the header, the sources and an empty episodes area", async () => {
    vi.mocked(api.getShow).mockResolvedValue(withSource);
    renderPage();
    expect(await screen.findByText("Alpha")).toBeTruthy();
    expect(screen.getByText("/shows/Alpha")).toBeTruthy();
    expect(screen.getByText("Part One")).toBeTruthy();
    expect(screen.getByText("No episodes yet.")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Custom Shows/ })).toBeTruthy();
  });

  it("removes a source after confirming", async () => {
    vi.mocked(api.getShow).mockResolvedValue(withSource);
    vi.mocked(api.deleteShowSource).mockResolvedValue(undefined);
    renderPage();
    await screen.findByText("Part One");
    fireEvent.pointerDown(screen.getByLabelText("Actions for Part One"), {
      button: 0,
      ctrlKey: false,
    });
    fireEvent.click(await screen.findByText("Remove source"));
    await waitFor(() => expect(api.deleteShowSource).toHaveBeenCalledWith(4, 9));
  });
});
