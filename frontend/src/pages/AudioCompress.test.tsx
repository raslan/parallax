// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import type { Job } from "@/types/job";
import type { JobFiles } from "@/types/jobFile";

const calls = vi.hoisted(() => ({
  start: vi.fn(),
  above: vi.fn(),
  catalogue: vi.fn(),
  jobs: [] as Job[],
  files: { kind: "audio", files: [] } as JobFiles,
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  const codec = (id: string, label: string, def: number) => ({
    id,
    label,
    encoder: `lib${id}`,
    ext: `.${id}`,
    bitrate_min: 32,
    bitrate_default: def,
    bitrate_max: 256,
    tiers: [],
  });
  return {
    ...actual,
    observatoryApi: { data: () => Promise.resolve({ favorites: [], aliases: [], covers: [] }) },
    api: {
      ...actual.api,
      getLibraryFolders: () =>
        Promise.resolve([
          { id: 1, name: "Talks", path: "/media/talks", libraries: [{ kind: "audio", id: 10 }] },
        ]),
      getCatalogue: () => calls.catalogue() as unknown,
      getJobs: () => Promise.resolve(calls.jobs),
      getJobFiles: () => Promise.resolve(calls.files),
    },
    audioLibrariesApi: {
      ...actual.audioLibrariesApi,
      listLibraries: () =>
        Promise.resolve([{ id: 10, name: "Talks", path: "/media/talks", file_count: 3 }]),
    },
    audioCompressApi: {
      codecs: () => Promise.resolve([codec("opus", "Opus", 128), codec("mp3", "MP3", 192)]),
      aboveTarget: (...a: unknown[]) => calls.above(...a) as unknown,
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
import { AudioCompress } from "./AudioCompress";

const row = (id: number, name: string, codec: string) => ({
  id,
  kind: "audio",
  library_id: 10,
  rel_path: name,
  name,
  codec,
  size: 5_000_000,
  duration: 100,
  has_thumbnail: false,
  has: [],
  missing: [],
});

const job = (over: Partial<Job>): Job => ({
  id: 5,
  type: "audio_compress",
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

beforeEach(() => {
  localStorage.clear();
  calls.jobs = [];
  calls.files = { kind: "audio", files: [] };
  calls.start.mockReset().mockResolvedValue({ job_id: 5 });
  calls.above
    .mockReset()
    .mockResolvedValue({ file_ids: [1, 2, 3], skip_ids: [], same_codec_headroom_pct: 15 });
  calls.catalogue
    .mockReset()
    .mockResolvedValue([
      row(1, "a.opus", "opus"),
      row(2, "b.mp3", "mp3"),
      row(3, "c.flac", "flac"),
    ]);
});
afterEach(cleanup);

function Feed() {
  useJobsFeed();
  return null;
}

let client: QueryClient;
function renderPage() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/audio-compress"]}>
        <ConfirmProvider>
          <Feed />
          <AudioCompress />
        </ConfirmProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const pick = async (name: string) =>
  fireEvent.click(await screen.findByRole("checkbox", { name: `Select ${name}` }));

async function started(button: string) {
  fireEvent.click(screen.getByRole("button", { name: button }));
  await waitFor(() => expect(calls.start).toHaveBeenCalled());
  return calls.start.mock.calls.at(-1)![0] as Record<string, unknown>;
}

it("sends every option with its default", async () => {
  renderPage();
  await pick("a.opus");
  expect(await started("Compress 1 file")).toEqual({
    file_ids: [1],
    codec: "opus",
    bitrate: 128,
    keep_original: true,
    m4a: false,
  });
});

it("sends the file type and originals choice, and the file type only for Opus", async () => {
  renderPage();
  await pick("a.opus");
  fireEvent.click(screen.getByRole("button", { name: /^File type/ }));
  fireEvent.click(screen.getByRole("button", { name: /^\.m4a/ }));
  fireEvent.click(screen.getByRole("switch", { name: "Keep originals" }));
  expect(await started("Compress 1 file")).toMatchObject({ m4a: true, keep_original: false });

  await pick("a.opus");
  fireEvent.click(screen.getByRole("button", { name: "MP3" }));
  expect(screen.queryByRole("button", { name: /^File type/ })).toBeNull();
  calls.start.mockClear();
  expect(await started("Compress 1 file")).toMatchObject({
    codec: "mp3",
    bitrate: 192,
    m4a: false,
  });
});

it("starts the Options button with the codec and bitrate", async () => {
  renderPage();
  expect(await screen.findByText("Target codec")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Close options" }));
  expect(screen.getByRole("button", { name: "Options Opus · 128k" })).toBeTruthy();
});

it("unselects exactly the files the server would skip", async () => {
  calls.above.mockResolvedValue({
    file_ids: [2, 3],
    skip_ids: [1],
    same_codec_headroom_pct: 15,
  });
  renderPage();
  fireEvent.click(await screen.findByRole("button", { name: "Select" }));
  await screen.findByText("skip");
  fireEvent.click(screen.getByRole("button", { name: "All" }));
  fireEvent.click(screen.getByRole("button", { name: "Skip 1 at target" }));
  expect(await started("Compress 2 files")).toMatchObject({ file_ids: [2, 3] });
});

it("smart-selects every file not in the picked codec", async () => {
  renderPage();
  await screen.findByRole("checkbox", { name: "Select a.opus" });
  fireEvent.click(screen.getByRole("button", { name: "Select" }));
  fireEvent.click(screen.getByRole("button", { name: "Smart select" }));
  fireEvent.click(await screen.findByRole("button", { name: /not Opus/ }));
  expect(await started("Compress 2 files")).toMatchObject({ file_ids: [2, 3] });
});

it("queues a second compress while one is running", async () => {
  calls.jobs = [job({ status: "running" })];
  renderPage();
  await pick("b.mp3");
  await started("Add 1 to queue");
});

it("says what a finished job left, on the file, and rereads the files", async () => {
  renderPage();
  await screen.findByRole("checkbox", { name: "Select a.opus" });
  const file = {
    id: 1,
    path: "/media/talks/a.opus",
    state: "queued" as const,
    size: 5_000_000,
    codec: "opus",
    result_path: null,
    result_size: null,
    error: null,
  };
  const tell = (status: Job["status"], files: JobFiles["files"]) => {
    calls.jobs = [job({ status })];
    calls.files = { kind: "audio", files };
    act(() => void client.invalidateQueries({ queryKey: ["jobs"] }));
  };
  tell("running", [file]);
  expect(await screen.findByText("Queued")).toBeTruthy();
  const reads = calls.above.mock.calls.length;
  tell("completed", [{ ...file, state: "skipped", error: "Already at target" }]);
  expect(await screen.findByText("Already at target")).toBeTruthy();
  await waitFor(() => expect(calls.above.mock.calls.length).toBeGreaterThan(reads));
});

it("shows a start that was refused, and keeps the selection", async () => {
  calls.start.mockRejectedValue(new Error('409: {"detail":"a.opus is already in a job."}'));
  renderPage();
  await pick("a.opus");
  fireEvent.click(screen.getByRole("button", { name: "Compress 1 file" }));
  expect((await screen.findByRole("alert")).textContent).toBe("a.opus is already in a job.");
  expect(screen.getByRole("button", { name: "Compress 1 file" })).toBeTruthy();
});
