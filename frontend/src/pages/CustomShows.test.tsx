// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach, onTestFinished } from "vitest";
import { act, render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      listShows: vi.fn(),
      createShow: vi.fn(),
      newShowFolder: vi.fn(),
      getShowsSettings: vi.fn(),
      putShowsSettings: vi.fn(),
      syncAllShows: vi.fn(),
    },
  };
});

vi.mock("@/components/folder-picker/DiskFolderPicker", () => ({
  DiskFolderPicker: ({ onSelect }: { onSelect: (p: string) => void }) => (
    <button type="button" onClick={() => onSelect("/media/picked")}>
      pick /media/picked
    </button>
  ),
}));

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

import { api } from "@/lib/api";
import { CustomShows } from "./CustomShows";

const show = (id: number, name: string) => ({
  id,
  name,
  folder: `/shows/${name}`,
  episode_order: "playlist" as const,
  write_metadata: true,
  options: {
    quality: "best",
    codec: "auto",
    download_subs: false,
    sub_langs: "en",
    impersonate: null,
    embed_metadata: true,
    embed_chapters: true,
  },
  created_at: null,
  last_synced_at: null,
  sources: [],
  episode_count: 0,
  season_count: 0,
  held_count: 0,
  missing_count: 0,
  syncing: false,
  has_poster: false,
  season_numbers_in_use: [],
});

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <CustomShows />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(api.getShowsSettings).mockResolvedValue({ base_dir: "/shows" });
  vi.mocked(api.putShowsSettings).mockImplementation(async (b) => b);
  vi.mocked(api.newShowFolder).mockImplementation(async (name, base) => ({
    folder: `${base}/${name} (server)`,
    exists: false,
    problem: null,
  }));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Custom Shows page", () => {
  it("shows an empty state with a New show button, and a created show appears as a card", async () => {
    vi.mocked(api.listShows)
      .mockResolvedValueOnce([])
      .mockResolvedValue([show(1, "Alpha")]);
    vi.mocked(api.createShow).mockResolvedValue(show(1, "Alpha"));
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "New show" }));
    fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Alpha" } });
    fireEvent.click(screen.getByRole("button", { name: "Create show" }));

    expect(await screen.findByRole("heading", { name: "Alpha" })).toBeDefined();
    expect(vi.mocked(api.createShow).mock.calls[0]![0]).toEqual({ name: "Alpha" });
  });

  it("shows a poster card with its counts and badges", async () => {
    vi.mocked(api.listShows).mockResolvedValue([
      {
        ...show(1, "Alpha"),
        has_poster: true,
        season_numbers_in_use: [],
        season_count: 2,
        episode_count: 5,
        held_count: 3,
        missing_count: 1,
        syncing: true,
      },
      show(2, "Beta"),
    ]);
    const { container } = renderPage();

    expect(await screen.findByText("2 seasons · 5 episodes")).toBeDefined();
    expect(screen.getByText("3 held")).toBeDefined();
    expect(screen.getByText("1 missing")).toBeDefined();
    expect(screen.getByText("Syncing")).toBeDefined();
    const imgs = container.querySelectorAll("img");
    expect(imgs).toHaveLength(1);
    expect(imgs[0]!.getAttribute("src")).toContain("/api/shows/1/poster");
    fireEvent.error(imgs[0]!);
    expect(container.querySelectorAll("img")).toHaveLength(0);
  });

  const openNew = async (name: string) => {
    vi.mocked(api.listShows).mockResolvedValue([]);
    vi.mocked(api.createShow).mockResolvedValue(show(1, "Alpha"));
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "New show" }));
    fireEvent.change(await screen.findByLabelText("Name"), { target: { value: name } });
  };

  it("shows the server's full path before the show is made", async () => {
    await openNew("Alpha: One");
    expect(await screen.findByText("/shows/Alpha: One (server)")).toBeDefined();
    expect(api.newShowFolder).toHaveBeenLastCalledWith("Alpha: One", "/shows");
    expect(api.createShow).not.toHaveBeenCalled();
  });

  it("makes the show in another base folder, and can go back to the usual one", async () => {
    await openNew("Alpha");
    fireEvent.click(screen.getByRole("button", { name: "Choose a base folder" }));
    fireEvent.click(await screen.findByRole("button", { name: "pick /media/picked" }));
    expect(await screen.findByText("/media/picked/Alpha (server)")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: /Use the one from/ }));
    expect(await screen.findByText("/shows/Alpha (server)")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Choose a base folder" }));
    fireEvent.click(await screen.findByRole("button", { name: "pick /media/picked" }));
    fireEvent.click(await screen.findByRole("button", { name: "Create show" }));
    await waitFor(() => expect(api.createShow).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.createShow).mock.calls[0]![0]).toEqual({
      name: "Alpha",
      base_dir: "/media/picked",
    });
  });

  it("does not create a show whose folder is taken", async () => {
    vi.mocked(api.newShowFolder).mockResolvedValue({
      folder: "/shows/Alpha",
      exists: true,
      problem: "Another show already uses this folder",
    });
    await openNew("Alpha");
    expect(await screen.findByText("Another show already uses this folder")).toBeDefined();
    expect(screen.getByRole("button", { name: "Create show" }).hasAttribute("disabled")).toBe(true);
  });

  it("starts empty again after a show was made", async () => {
    await openNew("Alpha");
    fireEvent.click(screen.getByRole("button", { name: "Choose a base folder" }));
    fireEvent.click(await screen.findByRole("button", { name: "pick /media/picked" }));
    await screen.findByText("/media/picked/Alpha (server)");
    fireEvent.click(screen.getByRole("button", { name: "Create show" }));
    await waitFor(() => expect(screen.queryByLabelText("Name")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "New show" }));
    const name = await screen.findByLabelText<HTMLInputElement>("Name");
    expect(name.value).toBe("");
    fireEvent.change(name, { target: { value: "Beta" } });
    expect(await screen.findByText("/shows/Beta (server)")).toBeDefined();
  });

  it("refuses an empty name without calling the server", async () => {
    vi.mocked(api.listShows).mockResolvedValue([]);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "New show" }));
    fireEvent.click(await screen.findByRole("button", { name: "Create show" }));
    expect(await screen.findByText("Give the show a name")).toBeDefined();
    expect(api.createShow).not.toHaveBeenCalled();
  });

  it("filters the cards with the search box and restores them when it is cleared", async () => {
    vi.mocked(api.listShows).mockResolvedValue([show(1, "Alpha"), show(2, "Beta")]);
    renderPage();

    const box = await screen.findByLabelText("Search shows…");
    fireEvent.change(box, { target: { value: "bet" } });
    expect(screen.queryByText("Alpha")).toBeNull();
    expect(screen.getByText("Beta")).toBeDefined();
    fireEvent.change(box, { target: { value: "" } });
    expect(screen.getByText("Alpha")).toBeDefined();
  });

  it("starts every show's sync from Sync all", async () => {
    vi.mocked(api.listShows).mockResolvedValue([show(1, "Alpha")]);
    vi.mocked(api.syncAllShows).mockResolvedValue({ started: [1], skipped: [] });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Sync all/ }));
    await waitFor(() => expect(api.syncAllShows).toHaveBeenCalledTimes(1));
  });

  it("keeps refreshing the cards while a show is syncing, then stops", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    onTestFinished(() => void vi.useRealTimers());
    vi.mocked(api.listShows)
      .mockResolvedValueOnce([{ ...show(1, "Alpha"), syncing: true }])
      .mockResolvedValue([show(1, "Alpha")]);
    renderPage();
    expect(await screen.findByText("Syncing")).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(2000));
    await waitFor(() => expect(screen.queryByText("Syncing")).toBeNull());
    const calls = vi.mocked(api.listShows).mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(2500));
    expect(vi.mocked(api.listShows).mock.calls.length).toBe(calls);
  });

  it("saves a new base folder as soon as it is picked", async () => {
    vi.mocked(api.listShows).mockResolvedValue([]);
    renderPage();

    expect(await screen.findByText("/shows")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    fireEvent.click(await screen.findByRole("button", { name: "pick /media/picked" }));
    await waitFor(() =>
      expect(api.putShowsSettings).toHaveBeenCalledWith({ base_dir: "/media/picked" }),
    );
    expect(await screen.findByText("/media/picked")).toBeDefined();
  });
});
