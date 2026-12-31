// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import type { Job } from "@/types/job";
import type { JobFile, JobFiles } from "@/types/jobFile";

const start = vi.hoisted(() => vi.fn());
const calls = vi.hoisted(() => ({
  jobs: [] as Job[],
  files: { kind: "audio", files: [] } as JobFiles,
  list: vi.fn(),
  restore: vi.fn(),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  const row = (id: number, name: string, duration?: number) => ({
    id,
    kind: "audio",
    library_id: 10,
    rel_path: name,
    name,
    size: 100,
    duration,
    has_thumbnail: false,
    has: [],
    missing: [],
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
      getCatalogue: () =>
        Promise.resolve([row(1, "long.mp3", 1451), row(2, "short.mp3", 20), row(3, "odd.mp3")]),
      getJobs: () => Promise.resolve(calls.jobs),
      getJobFiles: () => Promise.resolve(calls.files),
    },
    originalsApi: {
      list: (kind: string) => calls.list(kind) as unknown,
      restore: (id: number, numbered: boolean) => calls.restore(id, numbered) as unknown,
    },
    audioLibrariesApi: {
      ...actual.audioLibrariesApi,
      listLibraries: () =>
        Promise.resolve([{ id: 10, name: "Talks", path: "/media/talks", file_count: 3 }]),
    },
    audioToolboxApi: { start: (body: unknown) => start(body) as unknown },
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
import { resetJobFiles } from "@/lib/jobFilesStore";
import { AudioToolbox } from "./AudioToolbox";

beforeEach(() => {
  localStorage.clear();
  resetJobFiles();
  calls.jobs = [];
  calls.files = { kind: "audio", files: [] };
  calls.list.mockReset();
  calls.restore.mockReset().mockResolvedValue({});
  start.mockReset();
  start.mockResolvedValue({ job_id: 5 });
});
afterEach(cleanup);

/** The header, which follows the jobs for the whole app. */
function Feed() {
  useJobsFeed();
  return null;
}

let client: QueryClient;
async function renderPage() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = (there: boolean) => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/audio-toolbox"]}>
        <ConfirmProvider>
          <Feed />
          {there && <AudioToolbox />}
        </ConfirmProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(tree(true));
  await screen.findByText("long.mp3");
  return {
    leave: () => view.rerender(tree(false)),
    comeBack: () => view.rerender(tree(true)),
  };
}

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const addFix = (label: string) => {
  click("Add fix");
  click(new RegExp(`^${label}`));
};
const type = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByRole("spinbutton", { name: label }), { target: { value } });
const sent = async () => {
  await waitFor(() => expect(start).toHaveBeenCalled());
  return start.mock.calls[0]![0] as Record<string, unknown>;
};

describe("Audio Toolbox", () => {
  it("opens a file on click and selects it only while selecting", async () => {
    await renderPage();
    expect(screen.queryByRole("group", { name: "Selection" })).toBeNull();
    click("Select");
    fireEvent.click(screen.getByText("long.mp3"));
    expect(screen.getByText(/1 selected/)).toBeTruthy();
  });

  it("sends only the fixes in use", async () => {
    await renderPage();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select long.mp3" }));
    addFix("Trim");
    click("Remove Trim");
    addFix("Repair audio");
    click("Fix 1 file");
    expect(await sent()).toEqual({
      file_ids: [1],
      trim_start: 0,
      trim_end: 0,
      channel_op: null,
      normalize: false,
      repair_audio: true,
      to_m4a: false,
      keep_original: true,
    });
  });

  it("starts the channel fix on Force mono and sends the other fixes", async () => {
    await renderPage();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select long.mp3" }));
    addFix("Channel fix");
    expect(screen.getByRole("combobox").textContent).toContain("Force mono");
    addFix("Normalize loudness");
    addFix("Repackage to M4A");
    click("Fix 1 file");
    expect(await sent()).toMatchObject({ channel_op: "mono", normalize: true, to_m4a: true });
  });

  it("is off with no fix, saying why", async () => {
    await renderPage();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select long.mp3" }));
    const fix = screen.getByRole<HTMLButtonElement>("button", { name: "Fix 1 file" });
    expect(fix.disabled).toBe(true);
    expect(fix.title).toBe("Pick at least one fix");
  });

  it("explains every fix, and what each leaves unchanged", async () => {
    await renderPage();
    for (const label of [
      "Trim",
      "Channel fix",
      "Normalize loudness",
      "Repair audio",
      "Repackage to M4A",
    ])
      addFix(label);
    const drawer = screen.getByRole("complementary");
    for (const text of [
      "Cut seconds off the start and/or end.",
      "Remap channels — fix one-ear audio or collapse to mono.",
      "Even out loudness to EBU R128 (two-pass). No settings.",
      /WAV, AIFF\) and MP2 cannot be repaired and are left unchanged/,
      /Other files are left unchanged\. No settings\./,
    ])
      expect(within(drawer).getByText(text)).toBeTruthy();
  });

  it("shows the trimmed length and drops the files too short for it", async () => {
    await renderPage();
    click("Select");
    click("All");
    addFix("Trim");
    type(/Start/, "30");
    expect(screen.getByText("24:11 → 23:41")).toBeTruthy();
    expect(screen.getAllByText("Shorter than the trim")).toHaveLength(1);
    click("Skip 1 too short");
    click("Fix 2 files");
    expect(((await sent()).file_ids as number[]).sort()).toEqual([1, 3]);
  });

  it("is named for the page, and groups the fixes to add", async () => {
    await renderPage();
    const drawer = screen.getByRole("complementary", { name: "Toolbox options" });
    click("Add fix");
    const groups = [...drawer.querySelectorAll("ul")].map((ul) => [
      ul.previousElementSibling?.textContent,
      [...ul.querySelectorAll("button > span > span:first-child")].map((e) => e.textContent),
    ]);
    expect(groups).toEqual([
      ["Cut and time", ["Trim"]],
      ["Sound", ["Channel fix", "Normalize loudness", "Repair audio"]],
      ["File", ["Repackage to M4A"]],
    ]);
  });
});

describe("Audio Toolbox jobs on the files", () => {
  const job = (over: Partial<Job>): Job => ({
    id: 5,
    type: "audio_toolbox",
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
  const long = (over: Partial<JobFile>): JobFile => ({
    id: 1,
    path: "/media/talks/long.mp3",
    state: "queued",
    size: 100,
    codec: "mp3",
    result_path: null,
    result_size: null,
    error: null,
    ...over,
  });
  const tell = (jobs: Job[], files: JobFile[]) => {
    calls.jobs = jobs;
    calls.files = { kind: "audio", files };
    act(() => void client.invalidateQueries({ queryKey: ["jobs"] }));
  };

  it("cannot pick a file a job holds", async () => {
    await renderPage();
    tell([job({})], [long({})]);
    await screen.findByText("Queued");
    expect(screen.queryByRole("checkbox", { name: "Select long.mp3" })).toBeNull();
    click("Select");
    fireEvent.click(screen.getByText("long.mp3"));
    expect(screen.getByRole("status").textContent).toContain("0 selected");
    click("All");
    expect(screen.getByRole("status").textContent).toContain("2 selected");
  });

  it("puts the original back with Undo", async () => {
    await renderPage();
    tell([job({})], [long({})]);
    await screen.findByText("Queued");
    tell(
      [job({ status: "completed" })],
      [long({ state: "done", result_path: "/media/talks/long.mp3", result_size: 40 })],
    );
    calls.list.mockResolvedValue({
      entries: [{ id: 3, original_path: "/media/talks/long.mp3" }],
    });
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(calls.restore).toHaveBeenCalledWith(3, false));
    expect(calls.list).toHaveBeenCalledWith("audio");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Undo" })).toBeNull());
  });

  it("still says what failed after leaving and coming back", async () => {
    const page = await renderPage();
    tell([job({})], [long({})]);
    await screen.findByText("Queued");
    page.leave();
    expect(screen.queryByText("long.mp3")).toBeNull();
    tell([job({ status: "failed", error: "The disk is full" })], [long({ state: "queued" })]);
    await waitFor(() => expect(client.getQueryData<Job[]>(["jobs"])?.[0]?.status).toBe("failed"));
    page.comeBack();
    expect((await screen.findByRole("alert")).textContent).toContain("The disk is full");
  });
});
