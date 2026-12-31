// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import type { CatalogueRow } from "@/types/catalogue";
import type { Job } from "@/types/job";
import type { JobFile, JobFiles } from "@/types/jobFile";

const calls = vi.hoisted(() => ({
  catalogue: vi.fn(),
  heavy: vi.fn(),
  preview: vi.fn(),
  start: vi.fn(),
  retry: vi.fn(),
  jobs: [] as Job[],
  files: { kind: "video", files: [] } as JobFiles,
  list: vi.fn(),
  restore: vi.fn(),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    observatoryApi: { data: () => Promise.resolve({ favorites: [], aliases: [], covers: [] }) },
    api: {
      ...actual.api,
      getLibraryFolders: () =>
        Promise.resolve([
          { id: 1, name: "Movies", path: "/media/movies", libraries: [{ kind: "video", id: 10 }] },
        ]),
      getLibraries: () =>
        Promise.resolve([{ id: 10, name: "Movies", path: "/media/movies", file_count: 2 }]),
      getCatalogue: (...a: unknown[]) => calls.catalogue(...a) as unknown,
      getCatalogueHeavy: (...a: unknown[]) => calls.heavy(...a) as unknown,
      getJobs: () => Promise.resolve(calls.jobs),
      getJobFiles: () => Promise.resolve(calls.files),
      retryCpu: (id: number) => calls.retry(id) as unknown,
    },
    originalsApi: {
      list: (kind: string) => calls.list(kind) as unknown,
      restore: (id: number, numbered: boolean) => calls.restore(id, numbered) as unknown,
    },
    compressApi: {
      codecs: () => Promise.resolve([]),
      resolutions: () => Promise.resolve([]),
      audioOptions: () => Promise.resolve(undefined),
      encoderFamilies: () => Promise.resolve({}),
      combinePreview: (ids: number[]) => calls.preview(ids) as unknown,
      start: (body: unknown) => calls.start(body) as unknown,
    },
  };
});
vi.mock("@/hooks/useMediaQuery", () => ({ useMediaQuery: (q: string) => q.includes("min-width") }));
vi.mock("@/hooks/useLiveFiles", () => ({ useLiveFiles: () => {} }));
vi.mock("@/components/VirtualizedGrid", () => ({
  VirtualizedGrid: <T,>({
    items,
    renderItem,
  }: {
    items: T[];
    renderItem: (i: T) => React.ReactNode;
  }) => (
    <div>
      {items.map((i, n) => (
        <div key={n}>{renderItem(i)}</div>
      ))}
    </div>
  ),
}));

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

import { ConfirmProvider } from "@/components/ConfirmProvider";
import { useJobsFeed } from "@/hooks/useJobsFeed";
import { Compress } from "./Compress";

const row = (id: number, rel_path: string): CatalogueRow => ({
  id,
  kind: "video",
  library_id: 10,
  rel_path,
  name: rel_path.split("/").pop() ?? rel_path,
  size: 100,
  codec: "h264",
  scanned: true,
  status: "done",
  has_thumbnail: false,
  has: [],
  missing: [],
});

/** The settings stand beside the files, with Codec and Quality open. */
const openAudio = () => fireEvent.click(screen.getByRole("button", { name: /^Audio/ }));

/** The header, which follows the jobs for the whole app. */
function Feed() {
  useJobsFeed();
  return null;
}

let client: QueryClient;
function renderPage(url: string) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <ConfirmProvider>
          <Feed />
          <Compress />
        </ConfirmProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  calls.jobs = [];
  calls.files = { kind: "video", files: [] };
  calls.retry.mockReset().mockResolvedValue({ job_id: 9 });
  calls.list.mockReset();
  calls.restore.mockReset().mockResolvedValue({});
  calls.catalogue.mockReset();
  calls.heavy.mockReset();
  calls.catalogue.mockResolvedValue([row(1, "top.mp4"), row(2, "sub/deep.mp4")]);
  calls.heavy.mockResolvedValue([{ id: 1, audio_tracks: [] }]);
  calls.preview.mockReset();
  calls.preview.mockResolvedValue({ combine_ids: [1], skipped_ids: [] });
  calls.start.mockReset();
  calls.start.mockResolvedValue({ job_id: 5 });
});
afterEach(cleanup);

describe("Compress on the browse shell", () => {
  it("opens the single library straight in, with no library picker of its own", async () => {
    renderPage("/compress");
    expect(await screen.findByText("top.mp4")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Library" })).toBeNull();
    expect(screen.queryByText("deep.mp4")).toBeNull();
    expect(screen.getByRole("link", { name: /sub/ })).toBeTruthy();
  });

  it("asks for each file's audio tracks, for the whole library", async () => {
    renderPage("/compress");
    await screen.findByText("top.mp4");
    expect(calls.heavy).toHaveBeenCalledWith(1, "video", ["audio_tracks"]);
  });

  it("asks which files combine only once ticked, and sends the pick with the job", async () => {
    renderPage("/compress");
    await screen.findByText("top.mp4");
    expect(calls.preview).not.toHaveBeenCalled();

    openAudio();
    fireEvent.click(screen.getByRole("checkbox", { name: "Combine audio tracks" }));

    const line = "1 will be combined, 0 skipped (languages differ)";
    expect(await screen.findByText(line)).toBeTruthy();
    expect(calls.preview).toHaveBeenCalledWith([1]);
    fireEvent.click(await screen.findByRole("button", { name: "Select top.mp4" }));
    fireEvent.click(screen.getByRole("button", { name: "Compress 1 video" }));
    await waitFor(() => expect(calls.start).toHaveBeenCalled());
    expect(calls.start.mock.calls[0]![0]).toMatchObject({
      file_ids: [1],
      combine_audio: true,
      repair_audio: false,
    });
  });

  it("sends the repair pick with the job", async () => {
    renderPage("/compress");
    await screen.findByText("top.mp4");
    openAudio();
    fireEvent.click(screen.getByRole("checkbox", { name: "Repair audio" }));
    fireEvent.click(await screen.findByRole("button", { name: "Select top.mp4" }));
    fireEvent.click(screen.getByRole("button", { name: "Compress 1 video" }));
    await waitFor(() => expect(calls.start).toHaveBeenCalled());
    expect(calls.start.mock.calls[0]![0]).toMatchObject({ file_ids: [1], repair_audio: true });
  });

  it("selects only what is in view", async () => {
    renderPage("/compress");
    await screen.findByText("top.mp4");
    fireEvent.click(await screen.findByRole("button", { name: "Select top.mp4" }));
    await waitFor(() => expect(screen.getByText(/1 selected/)).toBeTruthy());
    expect(screen.getByRole("button", { name: "All" }).hasAttribute("disabled")).toBe(true);
  });
});

describe("selecting on Compress", () => {
  it("opens a file on click and selects it only while selecting", async () => {
    renderPage("/compress");
    fireEvent.click(await screen.findByText("top.mp4"));
    expect(await screen.findByRole("dialog", { name: "top.mp4" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close player" }));
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    fireEvent.click(screen.getByText("top.mp4"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Compress 1 video" })).toBeTruthy();
  });

  it("starts nothing when nothing is selected", async () => {
    renderPage("/compress");
    await screen.findByText("top.mp4");
    const run = screen.getByRole("button", { name: "Compress" });
    expect(run.hasAttribute("disabled")).toBe(true);
    fireEvent.click(run);
    expect(calls.start).not.toHaveBeenCalled();
  });

  it("offers to skip them also when every pick has the codec already", async () => {
    calls.catalogue.mockResolvedValue([{ ...row(1, "top.mp4"), codec: "hevc" }]);
    renderPage("/compress");
    fireEvent.click(await screen.findByRole("button", { name: "Select top.mp4" }));
    fireEvent.click(screen.getByRole("button", { name: "Skip 1 HEVC" }));
    expect(screen.getByRole("status").textContent).toContain("0 selected");
    expect(screen.getByRole("button", { name: "Compress" }).hasAttribute("disabled")).toBe(true);
  });

  it("points out the files that have the codec already, and leaves them out on request", async () => {
    localStorage.setItem("parallax-browse-scope:video", "all");
    calls.catalogue.mockResolvedValue([
      row(1, "top.mp4"),
      { ...row(2, "sub/deep.mp4"), codec: "hevc" },
    ]);
    renderPage("/compress");
    await screen.findByText("deep.mp4");
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    fireEvent.click(screen.getByRole("button", { name: "Skip 1 HEVC" }));
    expect(screen.queryByRole("button", { name: /^Skip/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Compress 1 video" }));
    await waitFor(() => expect(calls.start).toHaveBeenCalled());
    expect(calls.start.mock.calls[0]![0]).toMatchObject({ file_ids: [1] });
  });
});

describe("Copy video", () => {
  async function pickCopyVideo() {
    renderPage("/compress");
    await screen.findByText("top.mp4");
    fireEvent.click(screen.getByRole("button", { name: "Copy video" }));
  }

  async function selectAndFindButton() {
    fireEvent.click(await screen.findByRole("button", { name: "Select top.mp4" }));
    return screen.getByRole("button", { name: "Compress 1 video" });
  }

  it("sends the copy codec and hides the picture settings", async () => {
    await pickCopyVideo();
    expect(screen.queryByText("Quality (CRF)")).toBeNull();
    fireEvent.click(await selectAndFindButton());
    await waitFor(() => expect(calls.start).toHaveBeenCalled());
    expect(calls.start.mock.calls[0]![0]).toMatchObject({ codec: "copy", max_resolution: null });
  });

  it("will not start when the audio is copied too", async () => {
    await pickCopyVideo();
    openAudio();
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    expect((await selectAndFindButton()).hasAttribute("disabled")).toBe(true);
  });
});

describe("jobs on the files", () => {
  const job = (over: Partial<Job>): Job => ({
    id: 5,
    type: "compress",
    status: "running",
    library_id: 10,
    progress: 0,
    total_files: 1,
    processed_files: 0,
    current_file: null,
    error: null,
    settings: '{"keep_original": true}',
    created_at: "2026-01-01T00:00:00",
    started_at: null,
    finished_at: null,
    ...over,
  });
  const top = (over: Partial<JobFile>): JobFile => ({
    id: 1,
    path: "/media/movies/top.mp4",
    state: "queued",
    size: 100,
    codec: "h264",
    result_path: null,
    result_size: null,
    error: null,
    ...over,
  });
  const tell = (jobs: Job[], files: JobFile[]) => {
    calls.jobs = jobs;
    calls.files = { kind: "video", files };
    act(() => void client.invalidateQueries({ queryKey: ["jobs"] }));
  };
  beforeEach(() => {
    localStorage.setItem("parallax-browse-scope:video", "all");
  });

  it("queues, ends the selection, and marks the file on the page", async () => {
    calls.start.mockImplementation(() => {
      calls.jobs = [job({ status: "pending" })];
      calls.files = { kind: "video", files: [top({})] };
      return Promise.resolve({ job_id: 5 });
    });
    renderPage("/compress");
    fireEvent.click(await screen.findByRole("button", { name: "Select top.mp4" }));
    fireEvent.click(screen.getByRole("button", { name: "Compress 1 video" }));
    expect(await screen.findByText("Queued")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Select top.mp4" })).toBeNull();

    // The rest can still be queued, with other settings, and All leaves the busy one out.
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    fireEvent.click(screen.getByRole("button", { name: "Add 1 to queue" }));
    await waitFor(() => expect(calls.start).toHaveBeenCalledTimes(2));
    expect(calls.start.mock.calls[1]![0]).toMatchObject({ file_ids: [2] });
  });

  it.each(["grid", "list"])("shows progress, then the result and Undo, in the %s", async (view) => {
    renderPage("/compress");
    await screen.findByText("top.mp4");
    if (view === "list") {
      fireEvent.click(screen.getByRole("button", { name: "View & Filter" }));
      fireEvent.click(screen.getByRole("button", { name: "List view" }));
      fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    }
    tell([job({ file_progress: { "1": 0.43 } })], [top({ state: "running" })]);
    expect(await screen.findByText("43%")).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Progress of top.mp4" })).toBeTruthy();

    tell(
      [job({ status: "completed", processed_files: 1 })],
      [top({ state: "done", result_path: "/media/movies/top.mp4", result_size: 40 })],
    );
    expect(await screen.findByText(/100\.0 B to 40\.0 B/)).toBeTruthy();

    calls.list.mockResolvedValue({
      entries: [
        { id: 3, original_path: "/media/movies/top.mp4" },
        { id: 8, original_path: "/media/movies/top.mp4" },
        { id: 9, original_path: "/media/movies/other.mp4" },
      ],
    });
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(calls.restore).toHaveBeenCalledWith(8, false));
    await waitFor(() => expect(screen.queryByText(/100\.0 B to 40\.0 B/)).toBeNull());
  });

  it("keeps the result when an undo is refused", async () => {
    renderPage("/compress");
    await screen.findByText("top.mp4");
    tell([job({})], [top({})]);
    await screen.findByText("Queued");
    tell(
      [job({ status: "completed" })],
      [top({ state: "done", result_path: "/media/movies/top.mp4", result_size: 40 })],
    );
    calls.list.mockResolvedValue({
      entries: [{ id: 3, original_path: "/media/movies/top.mp4" }],
    });
    calls.restore.mockRejectedValue(new Error('409: {"detail":"The backup file has changed"}'));
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(calls.restore).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(false),
    );
  });

  it("names the file a refused job is about, and keeps the selection", async () => {
    calls.start.mockRejectedValue(new Error('409: {"detail":"top.mp4 is already in a job."}'));
    renderPage("/compress");
    fireEvent.click(await screen.findByRole("button", { name: "Select top.mp4" }));
    fireEvent.click(screen.getByRole("button", { name: "Compress 1 video" }));
    expect((await screen.findByRole("alert")).textContent).toBe("top.mp4 is already in a job.");
    expect(screen.getByRole("button", { name: "Compress 1 video" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("offers Retry with CPU after a GPU failure, and drops it once retried", async () => {
    renderPage("/compress");
    await screen.findByText("top.mp4");
    tell([job({})], [top({})]);
    await screen.findByText("Queued");
    tell(
      [
        job({
          status: "failed",
          error: "1 file(s) failed: top.mp4: GPU encode failed: no device",
          settings: '{"gpu_failed":["/media/movies/top.mp4"]}',
        }),
      ],
      [top({ state: "failed", error: "GPU encode failed: no device" })],
    );
    expect(await screen.findByText("GPU encode failed: no device")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Retry with CPU" }));
    await waitFor(() => expect(calls.retry).toHaveBeenCalledWith(5));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Retry with CPU" })).toBeNull(),
    );
  });
});
