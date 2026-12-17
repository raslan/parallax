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
      probeShowUrl: vi.fn(),
      addShowSource: vi.fn(),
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

  it("does not add a source twice when a retry follows a partial failure", async () => {
    vi.mocked(api.getShow).mockResolvedValue(withSource);
    vi.mocked(api.probeShowUrl).mockResolvedValue({
      kind: "channel",
      id: "c",
      title: "Chan",
      supports_sections: false,
      playlists: [
        { id: "p1", title: "First list", url: "https://y/p1" },
        { id: "p2", title: "Second list", url: "https://y/p2" },
      ],
    });
    vi.mocked(api.addShowSource)
      .mockResolvedValueOnce(withSource.sources[0]!)
      .mockRejectedValueOnce(new Error("409: Season 3 is already used"))
      .mockResolvedValue(withSource.sources[0]!);
    renderPage();
    await screen.findByText("Part One");
    fireEvent.click(screen.getByRole("button", { name: "Add source" }));
    fireEvent.change(await screen.findByLabelText("Link"), { target: { value: "https://y/@c" } });
    fireEvent.click(screen.getByRole("button", { name: "Look up" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "First list" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Second list" }));
    expect(screen.getByLabelText("Season for First list")).toHaveProperty("value", "2");
    expect(screen.getByLabelText("Season for Second list")).toHaveProperty("value", "3");

    const submit = () => fireEvent.click(screen.getByRole("button", { name: "Add source" }));
    submit();
    await waitFor(() => expect(api.addShowSource).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Add source" }).hasAttribute("disabled")).toBe(
        false,
      ),
    );
    submit();
    await waitFor(() => expect(api.addShowSource).toHaveBeenCalledTimes(3));
    const urls = vi.mocked(api.addShowSource).mock.calls.map((c) => c[1].url);
    expect(urls).toEqual(["https://y/p1", "https://y/p2", "https://y/p2"]);
  });
});
