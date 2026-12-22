// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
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
import { AudioControls } from "./AudioControls";
import type { AudioTrackInfo, FileDetails } from "@/types/organize";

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
});

const COUNTS = { files: 2, images: 0, videos: 2, audio: 0, other: 0, bytes: 20 };

let root: string | null = "/r";
beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  root = "/r";
  vi.mocked(api.getAudioControlsRoot).mockImplementation(async () => ({ root }));
  const done = async () => ({ status: "done" as const, folders_scanned: 1, root });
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

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/audio-controls"]}>
        <AudioControls />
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
    fireEvent.click(screen.getByRole("button", { name: "Add filter" }));
    fireEvent.click(screen.getByRole("option", { name: "Name" }));
    fireEvent.click(screen.getByRole("link", { name: /solo/ }));
    expect(await screen.findByText("No multi-track videos here")).toBeTruthy();
    expect(screen.queryByText("No files match")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Remove Name filter" }));
    expect(screen.queryByRole("button", { name: "Add filter" })).toBeNull();
  });

  it("offers no Type filter, since every file here is a video", async () => {
    renderPage();
    await screen.findByText("two.mkv");
    fireEvent.click(screen.getByRole("button", { name: "Add filter" }));
    expect(screen.getByRole("option", { name: "Name" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: "Type" })).toBeNull();
  });

  it("shows the same chips in a Tracks column in list view", async () => {
    renderPage();
    await screen.findByText("two.mkv");
    fireEvent.click(screen.getByRole("button", { name: "List view" }));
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
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Sort files" }), { key: "Enter" });
    expect(screen.getByRole("option", { name: "Duration" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: /Tag:/ })).toBeNull();
    expect(api.getOrganizeTags).not.toHaveBeenCalled();
  });
});
