// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import type { CatalogueRow } from "@/types/catalogue";
import type { Job } from "@/types/job";
import type { JobFile, JobFiles } from "@/types/jobFile";

const calls = vi.hoisted(() => ({
  catalogue: vi.fn(),
  heavy: vi.fn(),
  start: vi.fn(),
  jobs: [] as Job[],
  files: { kind: "video", files: [] } as JobFiles,
  retry: vi.fn(),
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
    toolboxApi: { start: (body: unknown) => calls.start(body) as unknown },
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
import { Toolbox } from "./Toolbox";

const row = (id: number, rel_path: string, duration?: number): CatalogueRow => ({
  id,
  kind: "video",
  library_id: 10,
  rel_path,
  name: rel_path.split("/").pop() ?? rel_path,
  size: 100,
  codec: "h264",
  duration,
  scanned: true,
  status: "done",
  has_thumbnail: false,
  has: [],
  missing: [],
});

/** The header, which follows the jobs for the whole app. */
function Feed() {
  useJobsFeed();
  return null;
}

let client: QueryClient;
function renderPage(url = "/toolbox") {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = (there: boolean) => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <ConfirmProvider>
          <Feed />
          {there && <Toolbox />}
        </ConfirmProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(tree(true));
  return {
    leave: () => view.rerender(tree(false)),
    comeBack: () => view.rerender(tree(true)),
  };
}

const drawer = () => screen.getByRole("complementary");
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const addFix = (label: string) => {
  click("Add fix");
  click(new RegExp(`^${label}`));
};
const pick = async (name: string) =>
  fireEvent.click(await screen.findByRole("button", { name: `Select ${name}` }));
const type = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByRole("spinbutton", { name: label }), { target: { value } });
const sent = async () => {
  await waitFor(() => expect(calls.start).toHaveBeenCalled());
  return calls.start.mock.calls[0]![0] as Record<string, unknown>;
};

beforeEach(() => {
  localStorage.clear();
  resetJobFiles();
  calls.jobs = [];
  calls.files = { kind: "video", files: [] };
  calls.retry.mockReset().mockResolvedValue({ job_id: 9 });
  calls.list.mockReset();
  calls.restore.mockReset().mockResolvedValue({});
  calls.catalogue.mockReset();
  calls.heavy.mockReset();
  calls.catalogue.mockResolvedValue([row(1, "top.mp4", 1451), row(2, "sub/deep.mp4")]);
  calls.heavy.mockResolvedValue([]);
  calls.start.mockReset();
  calls.start.mockResolvedValue({ job_id: 5 });
});
afterEach(cleanup);

describe("Toolbox on the browse shell", () => {
  it("opens the single library straight in, with no library picker of its own", async () => {
    renderPage();
    expect(await screen.findByText("top.mp4")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Library" })).toBeNull();
    expect(screen.queryByText("deep.mp4")).toBeNull();
    expect(screen.getByRole("link", { name: /sub/ })).toBeTruthy();
  });

  it("needs no heavy values", async () => {
    renderPage();
    await screen.findByText("top.mp4");
    expect(calls.heavy).not.toHaveBeenCalled();
  });

  it("selects only what is in view", async () => {
    renderPage();
    await screen.findByText("top.mp4");
    await pick("top.mp4");
    await waitFor(() => expect(screen.getByText(/1 selected/)).toBeTruthy());
    expect(screen.getByRole("button", { name: "All" }).hasAttribute("disabled")).toBe(true);
  });

  it("opens Smart select with conditions and no shortcuts", async () => {
    renderPage();
    await screen.findByText("top.mp4");
    click("Select");
    click("Smart select");
    expect(await screen.findByText("Or select the files that match")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Quick selections" })).toBeNull();
  });
});

describe("the fixes", () => {
  it("opens an added fix, and keeps its value when removed and added again", async () => {
    renderPage();
    await screen.findByText("top.mp4");
    addFix("Trim");
    type(/Start/, "30");
    click("Remove Trim");
    expect(screen.queryByRole("spinbutton", { name: /Start/ })).toBeNull();
    addFix("Trim");
    expect(screen.getByRole<HTMLInputElement>("spinbutton", { name: /Start/ }).value).toBe("30");
  });

  it("keeps its own order, not the order they were added", async () => {
    renderPage();
    await screen.findByText("top.mp4");
    addFix("Faststart");
    addFix("Rotate");
    addFix("Trim");
    const removes = within(drawer())
      .getAllByRole("button", { name: /^Remove / })
      .map((b) => b.getAttribute("aria-label"));
    expect(removes).toEqual(["Remove Trim", "Remove Rotate", "Remove Faststart"]);
  });

  it("says the value of a closed fix", async () => {
    renderPage();
    await screen.findByText("top.mp4");
    addFix("Rotate");
    click(/^Rotate/);
    expect(within(drawer()).getByText("90°")).toBeTruthy();
  });

  it("explains every fix", async () => {
    renderPage();
    await screen.findByText("top.mp4");
    for (const label of [
      "Trim",
      "Audio channel",
      "Rotate",
      "Normalize volume",
      "Repair audio",
      "Faststart",
      "A/V sync offset",
    ])
      addFix(label);
    for (const text of [
      /Cut seconds off the start and\/or end\. Stream-copied/,
      "Fix one-ear audio by copying one channel to both.",
      /Actually rotates pixels/,
      "Even out loudness (EBU R128, single-pass). No settings.",
      /Unreadable parts of the audio are replaced with silence\. No settings\./,
      /Move moov atom to front .* No settings\./,
      /Shift audio relative to video\. Positive delays/,
    ])
      expect(within(drawer()).getByText(text)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add fix" })).toBeNull();
  });

  it("sends only the fixes in use, and no sync of 0", async () => {
    renderPage();
    await screen.findByText("top.mp4");
    await pick("top.mp4");
    addFix("Trim");
    type(/End/, "5");
    click("Remove Trim");
    addFix("A/V sync offset");
    addFix("Repair audio");
    click("Fix 1 file");
    expect(await sent()).toEqual({
      file_ids: [1],
      trim_start: 0,
      trim_end: 0,
      audio_channel: null,
      rotate_deg: null,
      normalize: false,
      repair_audio: true,
      faststart: false,
      sync_offset_ms: null,
      keep_original: true,
    });
  });

  it("sends each fix's value, and Keep originals off", async () => {
    renderPage();
    await screen.findByText("top.mp4");
    await pick("top.mp4");
    fireEvent.click(screen.getByRole("switch", { name: "Keep originals" }));
    addFix("Trim");
    type(/Start/, "2");
    type(/End/, "-4");
    addFix("Audio channel");
    click("left");
    addFix("Rotate");
    click("180°");
    addFix("A/V sync offset");
    type(/ms/, "-20");
    addFix("Normalize volume");
    addFix("Faststart");
    click("Fix 1 file");
    expect(await sent()).toMatchObject({
      trim_start: 2,
      trim_end: 0,
      audio_channel: "left",
      rotate_deg: 180,
      sync_offset_ms: -20,
      normalize: true,
      faststart: true,
      keep_original: false,
    });
  });
});

describe("the Fix button", () => {
  it("is off with no fix, saying why, and off with nothing selected", async () => {
    renderPage();
    await screen.findByText("top.mp4");
    const fix = () => screen.getByRole<HTMLButtonElement>("button", { name: /^Fix/ });
    expect(fix().disabled).toBe(true);
    expect(fix().title).toBe("Pick at least one fix");
    await pick("top.mp4");
    expect(fix().disabled).toBe(true);
    addFix("Faststart");
    expect(fix().disabled).toBe(false);
    expect(fix().title).toBe("");
    click("None");
    expect(fix().disabled).toBe(true);
  });

  it("offers to queue while a job is going", async () => {
    calls.jobs = [{ id: 3, type: "toolbox_fix", status: "running" } as Job];
    renderPage();
    await screen.findByText("top.mp4");
    await pick("top.mp4");
    expect(await screen.findByRole("button", { name: "Add 1 to queue" })).toBeTruthy();
  });

  it("says why a job would not start", async () => {
    calls.start.mockRejectedValue(new Error("No fix selected"));
    renderPage();
    await screen.findByText("top.mp4");
    await pick("top.mp4");
    addFix("Faststart");
    click("Fix 1 file");
    expect((await screen.findByRole("alert")).textContent).toContain("No fix selected");
    expect(screen.getByText(/1 selected/)).toBeTruthy();
  });
});

describe("the trim on the files", () => {
  beforeEach(() => {
    calls.catalogue.mockResolvedValue([
      row(1, "long.mp4", 1451),
      row(2, "short.mp4", 20),
      row(3, "unknown.mp4"),
    ]);
  });

  it("shows the length before and after, and which files are too short", async () => {
    renderPage();
    await screen.findByText("long.mp4");
    expect(screen.queryByText("24:11 → 23:41")).toBeNull();
    addFix("Trim");
    type(/Start/, "30");
    expect(screen.getByText("24:11 → 23:41")).toBeTruthy();
    expect(screen.getAllByText("Shorter than the trim")).toHaveLength(1);
  });

  it("drops the picked files that are too short, and only those", async () => {
    renderPage();
    await screen.findByText("long.mp4");
    click("Select");
    click("All");
    addFix("Trim");
    type(/Start/, "30");
    click("Skip 1 too short");
    click("Fix 2 files");
    expect((await sent()).file_ids).toEqual([1, 3]);
  });

  it("offers no skip without a trim", async () => {
    renderPage();
    await screen.findByText("long.mp4");
    click("Select");
    click("All");
    addFix("Trim");
    type(/Start/, "30");
    click("Remove Trim");
    expect(screen.queryByRole("button", { name: /^Skip/ })).toBeNull();
  });

  it("says nothing until Start or End is above 0", async () => {
    calls.catalogue.mockResolvedValue([row(1, "long.mp4", 1451), row(2, "short.mp4", 20)]);
    renderPage();
    await screen.findByText("long.mp4");
    click("Select");
    click("All");
    addFix("Trim");
    expect(screen.queryByText("24:11 → 24:11")).toBeNull();
    type(/End/, "30");
    expect(screen.getByText("24:11 → 23:41")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Skip 1 too short" })).toBeTruthy();
    type(/End/, "0");
    expect(screen.queryByText(/→|Shorter than the trim/)).toBeNull();
    expect(screen.queryByRole("button", { name: /^Skip/ })).toBeNull();
  });
});

describe("the drawer", () => {
  it("is named for the page, and groups the fixes to add", async () => {
    renderPage();
    await screen.findByText("top.mp4");
    expect(screen.getByRole("complementary", { name: "Toolbox options" })).toBeTruthy();
    click("Add fix");
    const groups = [...drawer().querySelectorAll("ul")].map((ul) => [
      ul.previousElementSibling?.textContent,
      [...ul.querySelectorAll("button > span > span:first-child")].map((e) => e.textContent),
    ]);
    expect(groups).toEqual([
      ["Cut and time", ["Trim"]],
      ["Picture", ["Rotate"]],
      ["Sound", ["Audio channel", "Normalize volume", "Repair audio", "A/V sync offset"]],
      ["File", ["Faststart"]],
    ]);
  });

  it("turns the pictures while Rotate is in use", async () => {
    calls.catalogue.mockResolvedValue([{ ...row(1, "top.mp4"), has_thumbnail: true }]);
    renderPage();
    const picture = await screen.findByRole("img", { name: "top.mp4" });
    expect(picture.className).not.toContain("rotate");
    addFix("Rotate");
    expect(screen.getByRole("img", { name: "top.mp4" }).className).toContain("rotate-90");
    click("180°");
    expect(screen.getByRole("img", { name: "top.mp4" }).className).toContain("rotate-180");
    click("Remove Rotate");
    expect(screen.getByRole("img", { name: "top.mp4" }).className).not.toContain("rotate");
  });
});

describe("jobs on the files", () => {
  const job = (over: Partial<Job>): Job => ({
    id: 5,
    type: "toolbox_fix",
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

  it("cannot pick a file a job holds", async () => {
    calls.catalogue.mockResolvedValue([row(1, "top.mp4"), row(2, "other.mp4")]);
    renderPage();
    await screen.findByText("top.mp4");
    tell([job({})], [top({})]);
    await screen.findByText("Queued");
    expect(screen.queryByRole("button", { name: "Select top.mp4" })).toBeNull();
    click("Select");
    fireEvent.click(screen.getByText("top.mp4"));
    expect(screen.getByRole("status").textContent).toContain("0 selected");
    click("All");
    expect(screen.getByRole("status").textContent).toContain("1 selected");
  });

  it("puts the original back with Undo", async () => {
    renderPage();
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
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(calls.restore).toHaveBeenCalledWith(3, false));
    expect(calls.list).toHaveBeenCalledWith("video");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Undo" })).toBeNull());
  });

  it("still says what failed, with Retry, after leaving and coming back", async () => {
    const page = renderPage();
    await screen.findByText("top.mp4");
    tell([job({})], [top({})]);
    await screen.findByText("Queued");
    page.leave();
    expect(screen.queryByText("top.mp4")).toBeNull();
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
    await waitFor(() => expect(client.getQueryData<Job[]>(["jobs"])?.[0]?.status).toBe("failed"));
    page.comeBack();
    expect(await screen.findByText("GPU encode failed: no device")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("1 file(s) failed");
    fireEvent.click(screen.getByRole("button", { name: "Retry with CPU" }));
    await waitFor(() => expect(calls.retry).toHaveBeenCalledWith(5));
  });
});
