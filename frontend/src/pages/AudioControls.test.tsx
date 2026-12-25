// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      getAudioControlsRoot: vi.fn(),
      putAudioControlsRoot: vi.fn(),
      startAudioControlsScan: vi.fn(),
      getAudioControlsScan: vi.fn(),
      getAudioControlsFolder: vi.fn(),
      getAudioControlsFiles: vi.fn(),
      getAudioControlsDetails: vi.fn(),
      getOrganizeTags: vi.fn(),
      applyAudioControls: vi.fn(),
      getAudioControlsSample: vi.fn(),
      getJobs: vi.fn(),
      getJob: vi.fn(),
    },
  };
});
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
class WorkerStub {
  onmessage = null;
  postMessage() {}
  terminate() {}
  addEventListener() {}
  removeEventListener() {}
}
vi.stubGlobal("Worker", WorkerStub);
Element.prototype.scrollTo = vi.fn() as unknown as Element["scrollTo"];
Element.prototype.scrollIntoView = vi.fn();

import { api } from "@/lib/api";
import { ConfirmProvider } from "@/components/ConfirmProvider";
import { closeViewOptions, openViewOptions } from "@/test/viewOptions";
import { AudioControls } from "./AudioControls";
import type { AudioTrackInfo, FileDetails, ScanState } from "@/types/organize";
import type { Job } from "@/types/job";

const track = (language: string | null, isDefault = false): AudioTrackInfo => ({
  index: null,
  codec: "aac",
  language,
  title: null,
  default: isDefault,
  channels: 2,
  layout: "stereo",
  sample_rate: 48000,
  bitrate: 128000,
});

const details = (audio_tracks: AudioTrackInfo[]): FileDetails => ({
  duration: 1422,
  width: 1920,
  height: 1080,
  codec: "h264",
  bitrate: 2_000_000,
  audio_tracks,
  version: "10:99",
});

const COUNTS = { files: 2, images: 0, videos: 2, audio: 0, other: 0, bytes: 20 };

let root: string | null = "/r";
beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  root = "/r";
  vi.mocked(api.getJobs).mockResolvedValue([]);
  vi.mocked(api.getAudioControlsRoot).mockImplementation(async () => ({ root }));
  const done = async () => ({
    status: "done" as const,
    folders_scanned: 1,
    root,
    refreshing: false,
  });
  vi.mocked(api.startAudioControlsScan).mockImplementation(done);
  vi.mocked(api.getAudioControlsScan).mockImplementation(done);
  vi.mocked(api.getAudioControlsFolder).mockResolvedValue({
    path: "/r",
    name: "r",
    parent: null,
    breadcrumbs: [{ name: "r", path: "/r" }],
    direct: COUNTS,
    total: COUNTS,
    subfolders: [],
  });
  vi.mocked(api.getAudioControlsFiles).mockResolvedValue(
    ["two.mkv", "one.mkv"].map((name) => ({
      name,
      path: `/r/${name}`,
      kind: "video" as const,
      size: 10,
      mtime: 0,
    })),
  );
  vi.mocked(api.getAudioControlsDetails).mockResolvedValue({
    details: {
      "/r/two.mkv": details([track("jpn"), track("eng", true)]),
      "/r/one.mkv": details([track("eng", true)]),
    },
  });
});
afterEach(cleanup);

function renderPage(
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } }),
) {
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/audio-controls"]}>
        <ConfirmProvider>
          <AudioControls />
        </ConfirmProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const chips = () => screen.getAllByRole("list", { name: "Audio tracks" }).map((l) => l.textContent);

describe("AudioControls", () => {
  it("shows the choose-folder state when no folder is chosen", async () => {
    root = null;
    renderPage();
    expect(await screen.findByRole("button", { name: "Choose folder" })).toBeTruthy();
    expect(api.startAudioControlsScan).not.toHaveBeenCalled();
  });

  it("lists only videos with several audio tracks and counts the hidden ones", async () => {
    renderPage();
    expect(await screen.findByText("1 video with a single audio track is hidden")).toBeTruthy();
    expect(screen.getByText("two.mkv")).toBeTruthy();
    expect(screen.queryByText("one.mkv")).toBeNull();
    expect(screen.getByText("Files · 1")).toBeTruthy();
    expect(chips()).toEqual(["JPNENG ★ (default)"]);
  });

  it("says why a folder of single-track videos lists nothing", async () => {
    vi.mocked(api.getAudioControlsDetails).mockResolvedValue({
      details: {
        "/r/two.mkv": details([track("eng", true)]),
        "/r/one.mkv": details([track("eng", true)]),
      },
    });
    renderPage();
    expect(await screen.findByText("No multi-track videos here")).toBeTruthy();
    expect(screen.getByText("2 videos with a single audio track are hidden")).toBeTruthy();
  });

  it("counts unreadable videos and does not claim there are no multi-track ones", async () => {
    vi.mocked(api.getAudioControlsDetails).mockResolvedValue({
      details: { "/r/two.mkv": null, "/r/one.mkv": details([track("eng", true)]) },
    });
    renderPage();
    expect(
      await screen.findByText(
        "1 video with a single audio track is hidden · 1 video could not be read and is hidden",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Some videos could not be read")).toBeTruthy();
    expect(screen.queryByText("No multi-track videos here")).toBeNull();
  });

  it("counts videos with no audio track with the single-track ones", async () => {
    vi.mocked(api.getAudioControlsDetails).mockResolvedValue({
      details: { "/r/two.mkv": details([]), "/r/one.mkv": details([track("eng", true)]) },
    });
    renderPage();
    expect(
      await screen.findByText("2 videos with fewer than two audio tracks are hidden"),
    ).toBeTruthy();
  });

  it("keeps a filter removable in a folder with no multi-track videos", async () => {
    vi.mocked(api.getAudioControlsFolder).mockImplementation(async (path) => ({
      path,
      name: path.slice(path.lastIndexOf("/") + 1),
      parent: null,
      breadcrumbs: [{ name: "r", path: "/r" }],
      direct: COUNTS,
      total: COUNTS,
      subfolders:
        path === "/r" ? [{ name: "solo", path: "/r/solo", direct: COUNTS, total: COUNTS }] : [],
    }));
    vi.mocked(api.getAudioControlsFiles).mockImplementation(async (path) => [
      { name: "a.mkv", path: `${path}/a.mkv`, kind: "video", size: 10, mtime: 0 },
    ]);
    vi.mocked(api.getAudioControlsDetails).mockImplementation(async (paths) => ({
      details: Object.fromEntries(
        paths.map((p) => [
          p,
          details(
            p.startsWith("/r/solo/") ? [track("eng", true)] : [track("jpn"), track("eng", true)],
          ),
        ]),
      ),
    }));
    renderPage();
    await screen.findByText("a.mkv");
    await openViewOptions();
    fireEvent.click(screen.getByRole("button", { name: "Add filter" }));
    fireEvent.click(screen.getByRole("option", { name: "Filename" }));
    closeViewOptions();
    fireEvent.click(screen.getByRole("link", { name: /solo/ }));
    expect(await screen.findByText("No multi-track videos here")).toBeTruthy();
    expect(screen.queryByText("No files match")).toBeNull();
    await openViewOptions();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    closeViewOptions();
    expect(screen.getByRole("button", { name: "View & Filter" })).toBeTruthy();
  });

  it("narrows folders and videos with the name box, dropping a pick it hides", async () => {
    vi.mocked(api.getAudioControlsFolder).mockResolvedValue({
      path: "/r",
      name: "r",
      parent: null,
      breadcrumbs: [{ name: "r", path: "/r" }],
      direct: COUNTS,
      total: COUNTS,
      subfolders: ["Season 1", "Extras"].map((name) => ({
        name,
        path: `/r/${name}`,
        direct: COUNTS,
        total: COUNTS,
      })),
    });
    renderPage();
    fireEvent.click(await screen.findByText("two.mkv"));
    expect(screen.getByText(/1 selected/)).toBeTruthy();
    await openViewOptions();
    fireEvent.change(screen.getByRole("textbox", { name: "Filter by name…" }), {
      target: { value: "season" },
    });
    closeViewOptions();
    expect(screen.getByRole("link", { name: /Season 1/ })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Extras/ })).toBeNull();
    expect(screen.getByText("No files match")).toBeTruthy();
    expect(screen.queryByText(/1 selected/)).toBeNull();
  });

  it("offers only the filters a video has a value for", async () => {
    renderPage();
    await screen.findByText("two.mkv");
    await openViewOptions();
    fireEvent.click(screen.getByRole("button", { name: "Add filter" }));
    expect(screen.getByRole("option", { name: "Audio language" })).toBeTruthy();
    for (const name of ["Type", "Format", "Camera", "Sample rate", "Tag: Title"]) {
      expect(screen.queryByRole("option", { name })).toBeNull();
    }
  });

  it("shows the same chips in a Tracks column in list view", async () => {
    renderPage();
    await screen.findByText("two.mkv");
    await openViewOptions();
    fireEvent.click(screen.getByRole("button", { name: "List view" }));
    closeViewOptions();
    expect(screen.getByText("Tracks")).toBeTruthy();
    expect(chips()).toEqual(["JPNENG ★ (default)"]);
  });

  it("selects only the visible files when selecting all", async () => {
    renderPage();
    await screen.findByText("1 video with a single audio track is hidden");
    fireEvent.click(screen.getByRole("button", { name: /in this folder/ }));
    const bar = screen.getByRole("region", { name: "Selection actions" });
    expect(bar.textContent).toContain("1 selected");
  });

  it("offers no tag sorts and never reads tags", async () => {
    renderPage();
    await screen.findByText("two.mkv");
    await openViewOptions();
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Sort" }), { key: "Enter" });
    expect(screen.getByRole("option", { name: "Duration" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: /Tag:/ })).toBeNull();
    expect(api.getOrganizeTags).not.toHaveBeenCalled();
  });
});

const job = (patch: Partial<Job>): Job => ({
  id: 7,
  type: "audio_tracks",
  status: "completed",
  library_id: null,
  progress: 100,
  total_files: 1,
  processed_files: 1,
  current_file: null,
  error: null,
  settings: JSON.stringify({ video_paths: ["/r/a.mkv"] }),
  created_at: "",
  started_at: null,
  finished_at: null,
  ...patch,
});

describe("AudioControls, Edit tracks", () => {
  beforeEach(() => {
    vi.mocked(api.getAudioControlsFiles).mockResolvedValue(
      ["a.mkv", "b.mkv"].map((name) => ({
        name,
        path: `/r/${name}`,
        kind: "video" as const,
        size: 10,
        mtime: 0,
      })),
    );
    vi.mocked(api.getAudioControlsDetails).mockResolvedValue({
      details: {
        "/r/a.mkv": details([track("jpn", true), track("eng")]),
        "/r/b.mkv": details([track("eng", true), track("jpn")]),
      },
    });
    vi.mocked(api.applyAudioControls).mockResolvedValue({ job_id: 7 });
    vi.mocked(api.getJob).mockResolvedValue(job({}));
  });

  async function openSheet() {
    renderPage();
    await screen.findByText("a.mkv");
    fireEvent.click(screen.getByRole("button", { name: /in this folder/ }));
    fireEvent.click(screen.getByRole("button", { name: "Edit tracks" }));
    expect(screen.getByText("Edit tracks · 2 files")).toBeTruthy();
  }

  it("sends only the files that change, after a confirm, then reads them again", async () => {
    await openSheet();
    const apply = () => screen.getByRole("button", { name: /^Apply to/ }) as HTMLButtonElement;
    expect(apply().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Default: English" }));
    const english = screen.getByRole("button", { name: "Default: English" });
    expect(english.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(english);
    expect(apply().disabled).toBe(true);
    fireEvent.click(english);
    expect(screen.getByText("English ★ · Japanese")).toBeTruthy();
    expect(screen.getByText("default → English")).toBeTruthy();
    expect(apply().textContent).toBe("Apply to 1 file");
    fireEvent.click(apply());
    expect(await screen.findByText("1 file: make English the default")).toBeTruthy();
    expect(api.applyAudioControls).not.toHaveBeenCalled();
    const read = vi.mocked(api.getAudioControlsDetails).mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Apply changes" }));

    expect(await screen.findByText("Audio tracks changed")).toBeTruthy();
    // Not left holding whichever files the job happened not to change.
    expect(screen.queryByText(/\d selected/)).toBeNull();
    expect(api.applyAudioControls).toHaveBeenCalledWith([
      {
        path: "/r/a.mkv",
        version: "10:99",
        expect: [
          { language: "jpn", title: null },
          { language: "eng", title: null },
        ],
        remove: [],
        combine: [],
        default: 1,
        languages: {},
      },
    ]);
    expect(screen.queryByText("Edit tracks · 2 files")).toBeNull();
    // Same path, size and mtime: only dropping the cached details reads the file again.
    await waitFor(() =>
      expect(vi.mocked(api.getAudioControlsDetails).mock.calls.slice(read)).toContainEqual([
        ["/r/a.mkv"],
      ]),
    );
  });

  it("keeps the sheet and says why when the job cannot start", async () => {
    vi.mocked(api.applyAudioControls).mockRejectedValue(
      new Error('409: {"detail": "Another job is working on these files."}'),
    );
    await openSheet();
    fireEvent.click(screen.getByRole("button", { name: "Default: English" }));
    fireEvent.click(screen.getByRole("button", { name: /^Apply to/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Apply changes" }));
    expect(
      (await screen.findAllByText("Another job is working on these files.")).length,
    ).toBeGreaterThan(0);
    expect(screen.getByText("Edit tracks · 2 files")).toBeTruthy();
  });

  it("will not remove every track of a group", async () => {
    await openSheet();
    for (const name of ["Japanese", "English"]) pickAction(name, "Remove");
    expect(screen.getByText("Keep at least one track")).toBeTruthy();
    const apply = screen.getByRole("button", { name: /^Apply to/ }) as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
  });

  function pickAction(track: string, action: string) {
    const choice = screen.getByRole("radiogroup", { name: `Keep, remove or combine ${track}` });
    fireEvent.click(within(choice).getByRole("radio", { name: action }));
  }

  it("combines the marked tracks, with one Default for the combined track", async () => {
    await openSheet();
    pickAction("Japanese", "Combine");
    expect(screen.getByText("Mark two or more tracks to combine")).toBeTruthy();
    pickAction("English", "Combine");
    expect(screen.getByText("Combined (Japanese + English) ★")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Default: English" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Default: combined track" }));
    fireEvent.click(screen.getByRole("button", { name: "Apply to 2 files" }));
    expect(
      await screen.findByText(
        "2 files: combine Japanese, English into one track, make the combined track the default",
      ),
    ).toBeTruthy();
    expect(screen.getByText(/^2 files mix languages: Japanese and English/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Apply changes" }));
    await waitFor(() => expect(api.applyAudioControls).toHaveBeenCalled());
    expect(vi.mocked(api.applyAudioControls).mock.calls[0]![0]).toMatchObject([
      { path: "/r/a.mkv", combine: [0, 1], default: "master" },
      { path: "/r/b.mkv", combine: [0, 1], default: "master" },
    ]);
  });

  it("forgets a combined-track default once nothing is combined", async () => {
    await openSheet();
    pickAction("Japanese", "Combine");
    pickAction("English", "Combine");
    fireEvent.click(screen.getByRole("button", { name: "Default: combined track" }));
    pickAction("Japanese", "Keep");
    pickAction("English", "Keep");
    const apply = screen.getByRole("button", { name: /^Apply to/ }) as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
  });

  it("combines all from the card, which shuts out the language rules", async () => {
    await openSheet();
    const all = screen.getByRole("checkbox", { name: "Combine all tracks in each file" });
    fireEvent.click(all);
    for (const name of ["Default language", "Keep only"]) {
      expect((screen.getByRole("combobox", { name }) as HTMLButtonElement).disabled).toBe(true);
    }
    expect(screen.getByText("combine Japanese, English · default → Combined")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Apply to 2 files" })).toBeTruthy();
    fireEvent.click(all);
    expect(
      (screen.getByRole("combobox", { name: "Keep only" }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it("tags the track of every file of a group, at each file's own number", async () => {
    await openSheet();
    pickOption("Language of Japanese", "French");
    expect(screen.getByText("Japanese → French")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Apply to 2 files" }));
    fireEvent.click(await screen.findByRole("button", { name: "Apply changes" }));
    await waitFor(() => expect(api.applyAudioControls).toHaveBeenCalled());
    expect(vi.mocked(api.applyAudioControls).mock.calls[0]![0]).toMatchObject([
      { path: "/r/a.mkv", languages: { 0: "fre" } },
      { path: "/r/b.mkv", languages: { 1: "fre" } },
    ]);
  });

  function pickOption(select: string, option: string) {
    fireEvent.keyDown(screen.getByRole("combobox", { name: select }), { key: "Enter" });
    fireEvent.click(screen.getByRole("option", { name: option }));
  }

  it("lets the card act on a chosen tag, whichever was picked first", async () => {
    vi.mocked(api.getAudioControlsDetails).mockResolvedValue({
      details: {
        "/r/a.mkv": details([track("jpn", true), track(null)]),
        "/r/b.mkv": details([track("jpn", true), track(null)]),
      },
    });
    await openSheet();
    pickOption("Language of Untagged", "English");
    pickOption("Default language", "English");
    expect(screen.getByText("2 of 2 have it")).toBeTruthy();
    expect(screen.getByText("default → English · Untagged → English")).toBeTruthy();

    pickOption("Language of Untagged", "Untagged");
    expect(screen.getByText("2 files have no English and are left alone")).toBeTruthy();
    pickOption("Language of Untagged", "English");
    expect(screen.getByText("default → English · Untagged → English")).toBeTruthy();
    expect(screen.queryByText(/left alone/)).toBeNull();
  });

  it("groups a newly tagged track with a file that already has that language", async () => {
    vi.mocked(api.getAudioControlsDetails).mockResolvedValue({
      details: {
        "/r/a.mkv": details([track("jpn", true), track("ger")]),
        "/r/b.mkv": details([track("jpn", true), track(null)]),
      },
    });
    await openSheet();
    fireEvent.click(screen.getByRole("button", { name: /1 file · Japanese \+ German/ }));
    fireEvent.click(screen.getByRole("button", { name: /1 file · Japanese \+ Untagged/ }));
    pickOption("Language of Untagged", "German");
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Default language" }), { key: "Enter" });
    expect(screen.getAllByRole("option", { name: "German" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("option", { name: "German" }));
    expect(screen.getByText("2 of 2 have it")).toBeTruthy();
  });

  it("keeps the default on the language while its tags are moved", async () => {
    vi.mocked(api.getAudioControlsDetails).mockResolvedValue({
      details: {
        "/r/a.mkv": details([track("jpn", true), track("eng")]),
        "/r/b.mkv": details([track("jpn", true), track("eng")]),
      },
    });
    await openSheet();
    pickOption("Default language", "English");
    pickOption("Language of Japanese", "English");
    pickOption("Language of English", "Japanese");
    fireEvent.click(screen.getByRole("button", { name: "Apply to 2 files" }));
    fireEvent.click(await screen.findByRole("button", { name: "Apply changes" }));
    await waitFor(() => expect(api.applyAudioControls).toHaveBeenCalled());
    expect(vi.mocked(api.applyAudioControls).mock.calls[0]![0]).toMatchObject([
      { default: 0, languages: { 0: "eng", 1: "jpn" } },
      { default: 0, languages: { 0: "eng", 1: "jpn" } },
    ]);
  });

  it("drops the samples when the sheet closes", async () => {
    vi.mocked(api.getAudioControlsSample).mockResolvedValue({ audio: new Blob(), silent: true });
    await openSheet();
    const listen = () =>
      screen.getByRole("button", { name: "Listen to Japanese" }) as HTMLButtonElement;
    fireEvent.click(listen());
    await screen.findByText("Silent in this file");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit tracks" }));
    expect(screen.queryByText("Silent in this file")).toBeNull();
    expect(listen().disabled).toBe(false);
  });

  it("picks up a change job that was already running", async () => {
    vi.mocked(api.getJobs).mockResolvedValue([job({ status: "running" })]);
    vi.mocked(api.getJob).mockResolvedValue(
      job({ status: "running", progress: 40, current_file: "a.mkv" }),
    );
    renderPage();
    expect(await screen.findByText("Changing: a.mkv")).toBeTruthy();
  });

  it("keeps the edits being made when the scan of an opening ends", async () => {
    let scan: ScanState = { status: "running", folders_scanned: 1, root: "/r", refreshing: true };
    vi.mocked(api.startAudioControlsScan).mockImplementation(async () => scan);
    vi.mocked(api.getAudioControlsScan).mockImplementation(async () => scan);
    await openSheet();
    fireEvent.click(screen.getByRole("button", { name: "Default: English" }));
    const listed = vi.mocked(api.getAudioControlsFiles).mock.calls.length;
    vi.mocked(api.getAudioControlsFiles).mockResolvedValue(
      ["a.mkv", "b.mkv", "c.mkv"].map((name) => ({
        name,
        path: `/r/${name}`,
        kind: "video" as const,
        size: 10,
        mtime: 0,
      })),
    );
    scan = { status: "done", folders_scanned: 9, root: "/r", refreshing: false };
    await waitFor(() =>
      expect(vi.mocked(api.getAudioControlsFiles).mock.calls.length).toBeGreaterThan(listed),
    );
    await screen.findByText("9 folders indexed");
    expect(screen.getByText("Edit tracks · 2 files")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Apply to/ }).textContent).toBe("Apply to 1 file");
  });
});

describe("AudioControls scans again when opened", () => {
  it("lists a new video and the tracks files have now, once the scan ends", async () => {
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 30_000 } },
    });
    const first = renderPage(qc);
    await screen.findByText("two.mkv");
    expect(chips()).toEqual(["JPNENG ★ (default)"]);
    first.unmount();

    let scan: ScanState = { status: "running", folders_scanned: 1, root: "/r", refreshing: true };
    vi.mocked(api.startAudioControlsScan).mockImplementation(async () => scan);
    vi.mocked(api.getAudioControlsScan).mockImplementation(async () => scan);
    vi.mocked(api.getAudioControlsFiles).mockResolvedValue(
      ["two.mkv", "new.mkv"].map((name) => ({
        name,
        path: `/r/${name}`,
        kind: "video" as const,
        size: 10,
        mtime: 0,
      })),
    );
    vi.mocked(api.getAudioControlsDetails).mockResolvedValue({
      details: {
        "/r/two.mkv": details([track("fre"), track("eng", true)]),
        "/r/new.mkv": details([track("ger"), track("eng", true)]),
      },
    });
    renderPage(qc);
    await waitFor(() => expect(chips()).toEqual(["FREENG ★ (default)"]));
    expect(await screen.findByText(/Scanning/)).toBeTruthy();
    expect(screen.queryByText("new.mkv")).toBeNull();

    scan = { status: "done", folders_scanned: 9, root: "/r", refreshing: false };
    expect(await screen.findByText("new.mkv")).toBeTruthy();
    expect(api.startAudioControlsScan).toHaveBeenCalledTimes(2);
  });
});
