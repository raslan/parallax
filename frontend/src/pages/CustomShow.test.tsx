// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    observatoryApi: { matchFavorites: vi.fn() },
    api: {
      ...actual.api,
      getShow: vi.fn(),
      deleteShowSource: vi.fn(),
      deleteShow: vi.fn(),
      showRemovalPreview: vi.fn(),
      showSourceRemovalPreview: vi.fn(),
      updateShowSource: vi.fn(),
      showSourceChangePreview: vi.fn(),
      showSourceRenumberPreview: vi.fn(),
      probeShowUrl: vi.fn(),
      addShowSourcesBulk: vi.fn(),
      listShowEpisodes: vi.fn(),
      syncShow: vi.fn(),
      cancelShowSync: vi.fn(),
      cancelShowFolderMove: vi.fn(),
      deleteShowVideo: vi.fn(),
      redownloadShowVideo: vi.fn(),
      forgetShowVideo: vi.fn(),
    },
  };
});
const stream = vi.hoisted(() => ({
  snapshot: null as unknown,
  sent: null as unknown,
  send: (_d: unknown) => {},
}));
vi.mock("@/hooks/useEventSource", async () => {
  const { useEffect } = await import("react");
  return {
    useEventSource: (_url: string, cb: (d: unknown) => void) => {
      useEffect(() => {
        stream.send = cb;
        if (!stream.snapshot || stream.sent === stream.snapshot) return;
        stream.sent = stream.snapshot;
        cb(stream.snapshot);
      }, [cb]);
    },
  };
});
vi.mock("@/hooks/useIsDesktop", () => ({ useIsDesktop: () => true }));
const confirmMock = vi.hoisted(() => vi.fn((_opts: unknown) => Promise.resolve(true)));
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => confirmMock }));
const toastSpy = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastSpy }));

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

import { api, observatoryApi } from "@/lib/api";
import { CustomShow } from "./CustomShow";

afterEach(cleanup);

const withSource = {
  id: 4,
  name: "Alpha",
  folder: "/shows/Alpha",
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
  episode_count: 0,
  season_count: 0,
  held_count: 0,
  missing_count: 0,
  syncing: false,
  has_poster: false,
  season_numbers_in_use: [1],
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
      season_locked: false,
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
          <Route path="/custom-shows" element={<p>The shows list</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const episode = (id: number, season: number, n: number, title: string) => ({
  id,
  video_id: `v${id}`,
  title,
  uploader: "Up",
  upload_date: null,
  duration: 90,
  thumbnail_url: null,
  season,
  season_title: `Cast ${season}`,
  episode: n,
  state: "filed" as const,
  source_id: 9,
  last_error: null,
  path: null,
});

beforeEach(() => {
  vi.mocked(api.listShowEpisodes).mockResolvedValue([]);
});
afterEach(() => {
  stream.snapshot = null;
  vi.clearAllMocks();
});

describe("CustomShow sync and episodes", () => {
  const filed = [
    { ...episode(1, 1, 1, "Pilot"), path: "/shows/Alpha/a.mkv" },
    { ...episode(2, 1, 2, "Second"), path: "/shows/Alpha/b.mkv" },
  ];

  it("marks an episode that is an Observatory favorite", async () => {
    vi.mocked(api.getShow).mockResolvedValue(withSource);
    vi.mocked(api.listShowEpisodes).mockResolvedValue(filed);
    vi.mocked(observatoryApi.matchFavorites).mockResolvedValue({
      favorites: ["/shows/Alpha/a.mkv"],
    });
    renderPage();
    await screen.findByText("Pilot");
    expect(screen.getAllByRole("img", { name: "Observatory favorite" })).toHaveLength(1);
  });

  it("shows an error with a retry, not the episodes, when favorites cannot be read", async () => {
    vi.mocked(api.getShow).mockResolvedValue(withSource);
    vi.mocked(api.listShowEpisodes).mockResolvedValue(filed);
    vi.mocked(observatoryApi.matchFavorites).mockRejectedValue(new Error("no stars"));
    renderPage();
    expect(await screen.findByText("no stars")).toBeTruthy();
    expect(screen.queryByText("Pilot")).toBeNull();
    expect(screen.getByRole("button", { name: /Retry/ })).toBeTruthy();
  });

  it("starts a sync from the Sync button", async () => {
    vi.mocked(api.getShow).mockResolvedValue(withSource);
    vi.mocked(api.listShowEpisodes).mockResolvedValue([]);
    vi.mocked(api.syncShow).mockResolvedValue({ started: true });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /^Sync$/ }));
    await waitFor(() => expect(api.syncShow).toHaveBeenCalledWith(4));
  });

  it("keeps Sync disabled after a press until the stream catches up", async () => {
    vi.mocked(api.getShow).mockResolvedValue(withSource);
    vi.mocked(api.syncShow).mockResolvedValue({ started: true });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /^Sync$/ }));
    const busy = await screen.findByRole("button", { name: /Syncing/ });
    expect(busy.hasAttribute("disabled")).toBe(true);
    fireEvent.click(busy);
    expect(api.syncShow).toHaveBeenCalledTimes(1);
  });

  it("is not released by an error left over from the previous run", async () => {
    stream.snapshot = {
      active: false,
      phase: null,
      error: "Old problem",
      errors: ["Old problem"],
      total: 0,
      done: 0,
      videos: [],
    };
    vi.mocked(api.getShow).mockResolvedValue(withSource);
    vi.mocked(api.syncShow).mockResolvedValue({ started: true });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /^Sync$/ }));
    const busy = await screen.findByRole("button", { name: /Syncing/ });
    expect(busy.hasAttribute("disabled")).toBe(true);
  });

  it("reloads the episodes when a video fails while others still download", async () => {
    const video = { id: 1, title: "Broken", state: "waiting", reason: null as string | null };
    const snap = {
      active: true,
      phase: "downloading",
      error: null,
      errors: [],
      total: 2,
      done: 0,
      videos: [],
      queue: [video],
    };
    stream.snapshot = snap;
    vi.mocked(api.getShow).mockResolvedValue(withSource);
    renderPage();
    await screen.findByText("No episodes yet.");
    expect(api.listShowEpisodes).toHaveBeenCalledTimes(1);
    act(() =>
      stream.send({ ...snap, queue: [{ ...video, state: "failed", reason: "HTTP Error 503" }] }),
    );
    await waitFor(() => expect(api.listShowEpisodes).toHaveBeenCalledTimes(2));
    // A message that leaves the queue out keeps the list as it was.
    act(() => stream.send({ ...snap, done: 1, queue: null }));
    expect(screen.getByText("HTTP Error 503")).toBeTruthy();
  });

  it("disables Sync and shows per-video progress while the stream says active", async () => {
    stream.snapshot = {
      active: true,
      phase: "downloading",
      error: null,
      errors: [],
      total: 3,
      done: 1,
      videos: [{ id: 1, title: "Being fetched", progress: 40, speed: "2 MiB/s", eta: null }],
    };
    vi.mocked(api.getShow).mockResolvedValue(withSource);
    vi.mocked(api.listShowEpisodes).mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText("Downloading 2 of 3")).toBeTruthy();
    expect(screen.getByText("Being fetched")).toBeTruthy();
    const button = await screen.findByRole("button", { name: /Syncing/ });
    expect(button.hasAttribute("disabled")).toBe(true);
  });

  it("holds Sync back while the folder moves, and reloads the show when it has", async () => {
    const snap = { active: false, phase: null, error: null, errors: [], videos: [], queue: [] };
    const move = { old: "/a", new: "/b/Alpha", active: true, phase: "moving", files: 1 };
    stream.snapshot = { ...snap, move };
    vi.mocked(api.getShow).mockResolvedValue(withSource);
    renderPage();
    expect(await screen.findByText("Moving the show")).toBeTruthy();
    const button = await screen.findByRole("button", { name: /^Sync$/ });
    expect(button.hasAttribute("disabled")).toBe(true);
    const before = vi.mocked(api.getShow).mock.calls.length;
    act(() =>
      stream.send({ ...snap, move: { ...move, active: false, error: null, left_files: 0 } }),
    );
    await waitFor(() => expect(vi.mocked(api.getShow).mock.calls.length).toBeGreaterThan(before));
    expect(button.hasAttribute("disabled")).toBe(false);
  });

  it("cancels a move and says where the show is", async () => {
    const snap = { active: false, phase: null, error: null, errors: [], videos: [], queue: [] };
    const move = { old: "/a", new: "/b/Alpha", active: true, phase: "copying", files: 1 };
    stream.snapshot = { ...snap, move };
    vi.mocked(api.getShow).mockResolvedValue(withSource);
    vi.mocked(api.cancelShowFolderMove).mockResolvedValue(undefined);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(api.cancelShowFolderMove).toHaveBeenCalledWith(4));
    act(() => stream.send({ ...snap, move: null }));
    expect(toastSpy.success).toHaveBeenCalledWith(
      "Move cancelled. The show is still in its old folder.",
    );
    expect(screen.queryByText(/copied/)).toBeNull();
  });

  it("groups episodes by season and a search hides rows without folding seasons", async () => {
    vi.mocked(api.getShow).mockResolvedValue(withSource);
    vi.mocked(api.listShowEpisodes).mockResolvedValue([
      episode(1, 1, 1, "Apple talk"),
      episode(2, 1, 2, "Banana talk"),
      episode(3, 2, 1, "Cherry talk"),
    ]);
    renderPage();
    expect(await screen.findByText("Apple talk")).toBeTruthy();
    expect(screen.getByText(/Season 2 · Cast 2/)).toBeTruthy();

    fireEvent.click(screen.getByText(/Season 2 · Cast 2/));
    expect(screen.queryByText("Cherry talk")).toBeNull();
    const box = screen.getByLabelText("Search episodes…");
    fireEvent.change(box, { target: { value: "banana" } });
    expect(screen.queryByText("Apple talk")).toBeNull();
    expect(screen.queryByText(/Season 2/)).toBeNull();
    fireEvent.change(box, { target: { value: "" } });
    expect(screen.getByText("Apple talk")).toBeTruthy();
    expect(screen.getByText(/Season 2 · Cast 2/)).toBeTruthy();
    expect(screen.queryByText("Cherry talk")).toBeNull();
  });
});

describe("CustomShow row actions", () => {
  const openMenu = (title: string) =>
    fireEvent.pointerDown(screen.getByLabelText(`Actions for ${title}`), {
      button: 0,
      ctrlKey: false,
    });

  it("confirms Delete, says the video will not return, then deletes and reloads", async () => {
    vi.mocked(api.getShow).mockResolvedValue(withSource);
    vi.mocked(api.listShowEpisodes).mockResolvedValue([episode(1, 1, 1, "Apple talk")]);
    vi.mocked(api.deleteShowVideo).mockResolvedValue({
      ...episode(1, 1, 1, "Apple talk"),
      state: "deleted",
    });
    renderPage();
    await screen.findByText("Apple talk");
    openMenu("Apple talk");
    fireEvent.click(await screen.findByText("Delete"));
    await waitFor(() => expect(api.deleteShowVideo).toHaveBeenCalledWith(4, 1));
    const opts = confirmMock.mock.calls[0]![0] as { description: string; destructive: boolean };
    expect(opts.description).toMatch(/will not come back/);
    expect(opts.destructive).toBe(true);
    await waitFor(() =>
      expect(vi.mocked(api.listShowEpisodes).mock.calls.length).toBeGreaterThan(1),
    );
  });

  it("does nothing when the confirmation is declined", async () => {
    confirmMock.mockResolvedValueOnce(false);
    vi.mocked(api.getShow).mockResolvedValue(withSource);
    vi.mocked(api.listShowEpisodes).mockResolvedValue([
      { ...episode(2, 1, 2, "Gone"), state: "missing" as const },
    ]);
    renderPage();
    await screen.findByText("Gone");
    openMenu("Gone");
    fireEvent.click(await screen.findByText("Forget"));
    await waitFor(() => expect(confirmMock).toHaveBeenCalled());
    expect(api.forgetShowVideo).not.toHaveBeenCalled();
  });

  it("downloads a missing video again and forgets one after confirming", async () => {
    vi.mocked(api.getShow).mockResolvedValue(withSource);
    vi.mocked(api.listShowEpisodes).mockResolvedValue([
      { ...episode(2, 1, 2, "Gone"), state: "missing" as const },
    ]);
    vi.mocked(api.redownloadShowVideo).mockResolvedValue(episode(2, 1, 2, "Gone"));
    vi.mocked(api.forgetShowVideo).mockResolvedValue(undefined);
    renderPage();
    await screen.findByText("Gone");
    openMenu("Gone");
    fireEvent.click(await screen.findByText("Download again"));
    await waitFor(() => expect(api.redownloadShowVideo).toHaveBeenCalledWith(4, 2));
    openMenu("Gone");
    fireEvent.click(await screen.findByText("Forget"));
    await waitFor(() => expect(api.forgetShowVideo).toHaveBeenCalledWith(4, 2));
    expect(confirmMock).toHaveBeenCalledTimes(1);
  });
});

describe("CustomShow favorite warnings", () => {
  const WARNING = /files staged for deletion are favorites in Observatory/;
  const filed = [{ ...episode(1, 1, 1, "Pilot"), path: "/shows/Alpha/a.mkv" }];

  beforeEach(() => {
    vi.mocked(api.getShow).mockResolvedValue(withSource);
    vi.mocked(api.listShowEpisodes).mockResolvedValue(filed);
    vi.mocked(observatoryApi.matchFavorites).mockResolvedValue({
      favorites: ["/shows/Alpha/a.mkv"],
    });
  });

  it("warns before deleting a starred episode, and declining deletes nothing", async () => {
    confirmMock.mockResolvedValueOnce(false);
    renderPage();
    await screen.findByText("Pilot");
    await screen.findByRole("img", { name: "Observatory favorite" });
    fireEvent.pointerDown(screen.getByLabelText("Actions for Pilot"), {
      button: 0,
      ctrlKey: false,
    });
    fireEvent.click(await screen.findByText("Delete"));
    await waitFor(() => expect(confirmMock).toHaveBeenCalled());
    expect(JSON.stringify(confirmMock.mock.calls[0])).toMatch(WARNING);
    expect(api.deleteShowVideo).not.toHaveBeenCalled();
  });

  async function openShowDelete() {
    vi.mocked(api.showRemovalPreview).mockResolvedValue({
      videos: 1,
      files: 1,
      folder_stays: false,
    });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Settings/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Delete show…/ }));
    fireEvent.click(await screen.findByText("Delete the files too"));
  }

  it("warns when the show's files go and one is starred", async () => {
    await openShowDelete();
    expect(await screen.findByText(WARNING)).toBeTruthy();
  });

  it("blocks deleting the show's files when favorites cannot be read", async () => {
    vi.mocked(observatoryApi.matchFavorites).mockRejectedValue(new Error("stars offline"));
    await openShowDelete();
    const dialog = screen.getByRole("alertdialog");
    expect(await within(dialog).findByText(/stars offline/)).toBeTruthy();
    const go = screen.getByRole("button", { name: "Delete show and files" }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
  });

  it("reads favorites again when the show delete is reopened", async () => {
    vi.mocked(observatoryApi.matchFavorites).mockResolvedValue({ favorites: [] });
    await openShowDelete();
    const go = () =>
      screen.getByRole("button", { name: "Delete show and files" }) as HTMLButtonElement;
    await waitFor(() => expect(go().disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());

    let answer: (v: { favorites: string[] }) => void = () => {};
    vi.mocked(observatoryApi.matchFavorites).mockReturnValue(new Promise((r) => (answer = r)));
    fireEvent.click(screen.getByRole("button", { name: /Settings/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Delete show…/ }));
    fireEvent.click(await screen.findByText("Delete the files too"));
    await screen.findByText(/deletes 1 video/);
    expect(go().disabled).toBe(true);
    answer({ favorites: ["/shows/Alpha/a.mkv"] });
    expect(await screen.findByText(WARNING)).toBeTruthy();
  });

  it("reads favorites again when the source removal is reopened", async () => {
    vi.mocked(api.showSourceRemovalPreview).mockResolvedValue({ videos: 1, files: 1 });
    vi.mocked(observatoryApi.matchFavorites).mockResolvedValue({ favorites: [] });
    renderPage();
    await screen.findByText("Part One");
    const open = async () => {
      fireEvent.pointerDown(screen.getByLabelText("Actions for Part One"), {
        button: 0,
        ctrlKey: false,
      });
      fireEvent.click(await screen.findByText("Remove source"));
      fireEvent.click(await screen.findByText("Delete this source's videos"));
    };
    await open();
    const go = screen.getByRole("button", { name: "Remove and delete videos" });
    await waitFor(() => expect((go as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());

    vi.mocked(observatoryApi.matchFavorites).mockResolvedValue({
      favorites: ["/shows/Alpha/a.mkv"],
    });
    await open();
    expect(await screen.findByText(WARNING)).toBeTruthy();
  });

  it("warns when a removed source's videos go and one is starred", async () => {
    vi.mocked(api.showSourceRemovalPreview).mockResolvedValue({ videos: 1, files: 1 });
    renderPage();
    await screen.findByText("Part One");
    fireEvent.pointerDown(screen.getByLabelText("Actions for Part One"), {
      button: 0,
      ctrlKey: false,
    });
    fireEvent.click(await screen.findByText("Remove source"));
    fireEvent.click(await screen.findByText("Delete this source's videos"));
    expect(await screen.findByText(WARNING)).toBeTruthy();
  });
});

describe("CustomShow review alert", () => {
  it("links to the review page only while videos are held", async () => {
    vi.mocked(api.getShow).mockResolvedValue({ ...withSource, held_count: 1 });
    const first = renderPage();
    expect(await screen.findByText("1 video is waiting for review.")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Review/ }).getAttribute("href")).toBe(
      "/custom-shows/4/review",
    );
    first.unmount();

    vi.mocked(api.getShow).mockResolvedValue({ ...withSource, held_count: 4 });
    const second = renderPage();
    expect(await screen.findByText("4 videos are waiting for review.")).toBeTruthy();
    second.unmount();

    vi.mocked(api.getShow).mockResolvedValue(withSource);
    renderPage();
    await screen.findByText("Alpha");
    expect(screen.queryByText(/waiting for review/)).toBeNull();
  });
});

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
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    await waitFor(() => expect(api.deleteShowSource).toHaveBeenCalledWith(4, 9, false));
  });

  it("sends the delete choice when the videos are to go too", async () => {
    vi.mocked(api.getShow).mockResolvedValue(withSource);
    vi.mocked(api.deleteShowSource).mockResolvedValue(undefined);
    vi.mocked(api.showSourceRemovalPreview).mockResolvedValue({ videos: 5, files: 4 });
    renderPage();
    await screen.findByText("Part One");
    fireEvent.pointerDown(screen.getByLabelText("Actions for Part One"), {
      button: 0,
      ctrlKey: false,
    });
    fireEvent.click(await screen.findByText("Remove source"));
    fireEvent.click(await screen.findByText("Delete this source's videos"));
    expect(await screen.findByText(/deletes 5 videos/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove and delete videos" }));
    await waitFor(() => expect(api.deleteShowSource).toHaveBeenCalledWith(4, 9, true));
  });

  it("adds every picked source in one bulk call", async () => {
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
    vi.mocked(api.addShowSourcesBulk).mockResolvedValue([withSource.sources[0]!]);
    renderPage();
    await screen.findByText("Part One");
    fireEvent.click(screen.getByRole("button", { name: "Add source" }));
    fireEvent.change(await screen.findByLabelText("Link"), { target: { value: "https://y/@c" } });
    fireEvent.click(screen.getByRole("button", { name: "Look up" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "First list" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Second list" }));
    expect(screen.getByLabelText("Season for First list")).toHaveProperty("value", "2");
    expect(screen.getByLabelText("Season for Second list")).toHaveProperty("value", "3");

    fireEvent.click(screen.getByRole("button", { name: "Add source" }));
    await waitFor(() => expect(api.addShowSourcesBulk).toHaveBeenCalledTimes(1));
    const sent = vi.mocked(api.addShowSourcesBulk).mock.calls[0]!;
    expect(sent[0]).toBe(4);
    expect(sent[1].map((s) => [s.url, s.season_number])).toEqual([
      ["https://y/p1", 2],
      ["https://y/p2", 3],
    ]);
  });

  it("puts the server's per-item refusal on the matching playlist and adds nothing", async () => {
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
    vi.mocked(api.addShowSourcesBulk).mockRejectedValue(
      new Error(
        `422: ${JSON.stringify({
          detail: [{ loc: ["body", "sources", 1], msg: "Season 3 is already in use" }],
        })}`,
      ),
    );
    renderPage();
    await screen.findByText("Part One");
    fireEvent.click(screen.getByRole("button", { name: "Add source" }));
    fireEvent.change(await screen.findByLabelText("Link"), { target: { value: "https://y/@c" } });
    fireEvent.click(screen.getByRole("button", { name: "Look up" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "First list" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Second list" }));
    fireEvent.click(screen.getByRole("button", { name: "Add source" }));
    const row = (await screen.findByText("Season 3 is already in use")).closest("li")!;
    expect(within(row).getByText("Second list")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Season for Second list"), { target: { value: "9" } });
    expect(screen.queryByText("Season 3 is already in use")).toBeNull();
  });

  it("shows a refusal that matches no row as a general failure", async () => {
    vi.mocked(api.getShow).mockResolvedValue(withSource);
    vi.mocked(api.probeShowUrl).mockResolvedValue({
      kind: "channel",
      id: "c",
      title: "Chan",
      supports_sections: false,
      playlists: [{ id: "p1", title: "First list", url: "https://y/p1" }],
    });
    vi.mocked(api.addShowSourcesBulk).mockRejectedValue(
      new Error(
        `422: ${JSON.stringify({ detail: [{ loc: ["body", "sources"], msg: "Too many sources" }] })}`,
      ),
    );
    renderPage();
    await screen.findByText("Part One");
    fireEvent.click(screen.getByRole("button", { name: "Add source" }));
    fireEvent.change(await screen.findByLabelText("Link"), { target: { value: "https://y/@c" } });
    fireEvent.click(screen.getByRole("button", { name: "Look up" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "First list" }));
    fireEvent.click(screen.getByRole("button", { name: "Add source" }));
    expect(await screen.findByText("Too many sources")).toBeTruthy();
  });
});

describe("CustomShow delete", () => {
  async function openDialog() {
    vi.mocked(api.getShow).mockResolvedValue(withSource);
    vi.mocked(api.showRemovalPreview).mockResolvedValue({
      videos: 3,
      files: 2,
      folder_stays: false,
    });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Settings/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Delete show…/ }));
  }

  it("keeps the files by default, then goes to the list", async () => {
    vi.mocked(api.deleteShow).mockResolvedValue(undefined);
    await openDialog();
    fireEvent.click(await screen.findByRole("button", { name: "Delete show" }));
    await waitFor(() => expect(api.deleteShow).toHaveBeenCalledWith(4, false));
    expect(await screen.findByText("The shows list")).toBeTruthy();
    expect(toastSpy.success).toHaveBeenCalled();
  });

  it("sends delete_files when the second choice is picked", async () => {
    vi.mocked(api.deleteShow).mockResolvedValue(undefined);
    await openDialog();
    fireEvent.click(await screen.findByText("Delete the files too"));
    expect(await screen.findByText(/deletes 3 videos .*2 files/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Delete show and files" }));
    await waitFor(() => expect(api.deleteShow).toHaveBeenCalledWith(4, true));
    expect(await screen.findByText("The shows list")).toBeTruthy();
  });

  it("stays on the page and toasts when the delete fails", async () => {
    vi.mocked(api.deleteShow).mockRejectedValue(new Error("A file could not be removed."));
    await openDialog();
    fireEvent.click(await screen.findByRole("button", { name: "Delete show" }));
    await waitFor(() => expect(api.deleteShow).toHaveBeenCalled());
    expect(screen.queryByText("The shows list")).toBeNull();
    expect(toastSpy.success).not.toHaveBeenCalled();
  });
});

describe("CustomShow, edit source", () => {
  const channelShow = {
    ...withSource,
    season_numbers_in_use: [1, 2],
    sources: [{ ...withSource.sources[0]!, kind: "channel" as const }],
  };

  async function openEdit(show = channelShow) {
    vi.mocked(api.getShow).mockResolvedValue(show);
    renderPage();
    await screen.findByText("Part One");
    fireEvent.click(screen.getByLabelText("Edit Part One"));
    return await screen.findByRole("dialog");
  }

  it("opens from the pencil and says the changes are for later syncs", async () => {
    const dialog = await openEdit();
    expect(within(dialog).getByText(/future syncs only/)).toBeTruthy();
    expect(
      (within(dialog).getByRole("button", { name: "Save changes" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("sends only the fields that changed, then toasts", async () => {
    vi.mocked(api.updateShowSource).mockResolvedValue(channelShow.sources[0]!);
    const dialog = await openEdit();
    fireEvent.click(within(dialog).getByText("Hold for review"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(api.updateShowSource).toHaveBeenCalledWith(4, 9, { hold_for_review: true }),
    );
    await waitFor(() => expect(toastSpy.success).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  describe("moving the videos already in the season", () => {
    const locked = {
      ...channelShow,
      sources: [{ ...channelShow.sources[0]!, season_locked: true, season_number: 3 }],
    };
    const found = (over = {}) => ({
      season: 3,
      to: 5,
      renamed: 4,
      files: 4,
      held: 1,
      records: 0,
      refusal: null,
      ...over,
    });
    const tick = (dialog: HTMLElement) =>
      fireEvent.click(
        within(dialog).getByRole("checkbox", { name: /Also move the videos already/ }),
      );
    const type = (dialog: HTMLElement, value: string) =>
      fireEvent.change(within(dialog).getByLabelText("Season number"), { target: { value } });
    const save = (dialog: HTMLElement) =>
      within(dialog).getByRole("button", { name: "Save changes" }) as HTMLButtonElement;

    it("keeps the number locked and asks the server nothing until the option is on", async () => {
      const dialog = await openEdit(locked);
      expect((within(dialog).getByLabelText("Season number") as HTMLInputElement).disabled).toBe(
        true,
      );
      expect(api.showSourceRenumberPreview).not.toHaveBeenCalled();
      expect(save(dialog).disabled).toBe(true);
    });

    it("blocks Save until the preview is in, then confirms and sends the flag", async () => {
      let resolve: (v: ReturnType<typeof found>) => void = () => {};
      vi.mocked(api.showSourceRenumberPreview).mockReturnValue(new Promise((r) => (resolve = r)));
      vi.mocked(api.updateShowSource).mockResolvedValue(locked.sources[0]!);
      const dialog = await openEdit(locked);
      tick(dialog);
      type(dialog, "5");
      await within(dialog).findByText(/Counting the videos in Season 3/);
      expect(save(dialog).disabled).toBe(true);
      resolve(found());
      await within(dialog).findByText(
        /4 videos in Season 3 will be renamed to Season 5; the files on disk are renamed too/,
      );
      expect(api.showSourceRenumberPreview).toHaveBeenLastCalledWith(4, 9, 5);
      await waitFor(() => expect(save(dialog).disabled).toBe(false));
      fireEvent.click(save(dialog));
      await waitFor(() => expect(confirmMock).toHaveBeenCalled());
      expect(JSON.stringify(confirmMock.mock.calls.at(-1))).toMatch(
        /4 videos in Season 3 will be renamed to Season 5/,
      );
      await waitFor(() =>
        expect(api.updateShowSource).toHaveBeenCalledWith(4, 9, {
          season_number: 5,
          move_existing: true,
        }),
      );
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    });

    it("sends nothing when the confirm is declined", async () => {
      vi.mocked(api.showSourceRenumberPreview).mockResolvedValue(found());
      confirmMock.mockResolvedValueOnce(false);
      const dialog = await openEdit(locked);
      tick(dialog);
      type(dialog, "5");
      await within(dialog).findByText(/will be renamed to Season 5/);
      await waitFor(() => expect(save(dialog).disabled).toBe(false));
      fireEvent.click(save(dialog));
      await waitFor(() => expect(confirmMock).toHaveBeenCalled());
      expect(api.updateShowSource).not.toHaveBeenCalled();
      expect(screen.getByRole("dialog")).toBeTruthy();
    });

    it("shows the server's refusal and keeps Save blocked", async () => {
      vi.mocked(api.showSourceRenumberPreview).mockResolvedValue(
        found({
          season: null,
          refusal: "Season 5 is already in use. Use Move on the episode table.",
        }),
      );
      const dialog = await openEdit(locked);
      tick(dialog);
      type(dialog, "5");
      expect((await within(dialog).findByRole("alert")).textContent).toMatch(/already in use/);
      expect(save(dialog).disabled).toBe(true);
    });

    it("blocks Save and says so when the preview fails", async () => {
      vi.mocked(api.showSourceRenumberPreview).mockRejectedValue(new Error("boom"));
      const dialog = await openEdit(locked);
      tick(dialog);
      type(dialog, "5");
      expect((await within(dialog).findByRole("alert")).textContent).toMatch(
        /could not be checked/,
      );
      expect(save(dialog).disabled).toBe(true);
    });
  });

  it("selects the episodes of a kind that is turned off and closes", async () => {
    const on = { ...channelShow.sources[0]!, include_shorts: true };
    vi.mocked(api.listShowEpisodes).mockResolvedValue([episode(1, 1, 1, "Apple talk")]);
    vi.mocked(api.showSourceChangePreview).mockResolvedValue({
      shorts: { direction: "off", supported: true, count: 1, held: 0, episode_ids: [1] },
      live: null,
    });
    const dialog = await openEdit({ ...channelShow, sources: [on] });
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Shorts" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: /Select them/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.updateShowSource).not.toHaveBeenCalled();
    expect(await screen.findByText(/1 selected/)).toBeTruthy();
  });
});
