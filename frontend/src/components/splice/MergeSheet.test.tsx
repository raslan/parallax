// @vitest-environment jsdom
import type { ReactElement } from "react";
import { cleanup, fireEvent, render as renderBare, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { MergeSheet } from "./MergeSheet";
import type { VideoFile } from "@/types/file";
import type { SplicePreflight } from "@/types/splice";

vi.mock("@/components/VideoThumbnail", () => ({ VideoThumbnail: () => <div /> }));
vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  api: { fsBrowse: vi.fn() },
}));

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

afterEach(cleanup);

const render = (ui: ReactElement) =>
  renderBare(ui, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
    ),
  });

const file = (id: number, filename: string) =>
  ({ id, filename, duration: 60, size: 1000, scanned_at: null }) as VideoFile;

const pre = (over: Partial<SplicePreflight>): SplicePreflight => ({
  verdict: "copy",
  reference_file_id: 1,
  output_ext: ".mp4",
  output_dir: "/lib",
  library_root: "/lib",
  name_conflict: false,
  free_bytes: 10 ** 12,
  total_duration: 120,
  total_size: 2000,
  files: [
    {
      file_id: 1,
      filename: "a.mp4",
      size: 1000,
      duration: 60,
      width: 1920,
      height: 1080,
      fps: 24,
      vcodec: "h264",
      acodec: "aac",
      reasons: [],
    },
    {
      file_id: 2,
      filename: "b.mp4",
      size: 1000,
      duration: 60,
      width: 1920,
      height: 1080,
      fps: 24,
      vcodec: "h264",
      acodec: "aac",
      reasons: [],
    },
  ],
  ...over,
});

const base = {
  open: true,
  onOpenChange: vi.fn(),
  files: [file(1, "a.mp4"), file(2, "b.mp4")],
  preflightLoading: false,
  codecs: [],
  outputName: "joined",
  onOutputNameChange: vi.fn(),
  chapters: true,
  onChaptersChange: vi.fn(),
  codec: "h264",
  onCodecChange: vi.fn(),
  crf: 23,
  onCrfChange: vi.fn(),
  speed: "medium",
  onSpeedChange: vi.fn(),
  referenceId: 1,
  onReferenceChange: vi.fn(),
  sortMode: null,
  reverse: false,
  onSort: vi.fn(),
  onReverse: vi.fn(),
  onReorder: vi.fn(),
  onRemove: vi.fn(),
  starting: false,
  startError: null,
  onMerge: vi.fn(),
  preflightError: null,
  forceCpu: false,
  onForceCpuChange: vi.fn(),
  outputDir: null,
  onOutputDirChange: vi.fn(),
  audioPicks: {},
  onPickAudio: vi.fn(),
  keepSubtitles: false,
  onKeepSubtitlesChange: vi.fn(),
};

describe("MergeSheet", () => {
  it("shows the output folder and changes it", async () => {
    vi.mocked(api.fsBrowse).mockResolvedValue({ path: "/lib", parent: "/", dirs: [] });
    const onOutputDirChange = vi.fn();
    render(<MergeSheet {...base} onOutputDirChange={onOutputDirChange} preflight={pre({})} />);
    expect(screen.getByText("/lib")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    const select = await screen.findByRole<HTMLButtonElement>("button", { name: 'Select "lib"' });
    await waitFor(() => expect(select.disabled).toBe(false));
    fireEvent.click(select);
    expect(onOutputDirChange).toHaveBeenCalledWith("/lib");
  });

  it("offers the default folder again when the chosen one fails the preflight", () => {
    const onOutputDirChange = vi.fn();
    render(
      <MergeSheet
        {...base}
        outputDir="/lib/_originals"
        onOutputDirChange={onOutputDirChange}
        preflight={undefined}
        preflightError="Output folder is one the library does not scan"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Use default folder" }));
    expect(onOutputDirChange).toHaveBeenCalledWith(null);
  });

  it("shows the stream-copy banner and hides re-encode controls when compatible", () => {
    render(<MergeSheet {...base} preflight={pre({})} />);
    expect(screen.getByText(/stream copy/i)).toBeTruthy();
    expect(screen.queryByText(/quality \(crf\)/i)).toBeNull();
  });

  it("shows re-encode banner, reasons and controls when files mismatch", () => {
    const p = pre({ verdict: "reencode" });
    p.files[1]!.reasons = ["resolution 1280×720 ≠ 1920×1080"];
    render(<MergeSheet {...base} preflight={p} />);
    expect(screen.getByText(/re-encode needed/i)).toBeTruthy();
    expect(screen.getByText(/resolution 1280×720/)).toBeTruthy();
    expect(screen.getByText(/quality \(crf\)/i)).toBeTruthy();
  });

  it("disables Merge on a name conflict and warns", () => {
    render(<MergeSheet {...base} preflight={pre({ name_conflict: true })} />);
    expect(screen.getByText(/already exists/i)).toBeTruthy();
    const btn = screen.getByRole("button", { name: /merge 2 files/i }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
  });

  it("warns when free disk space is short", () => {
    render(<MergeSheet {...base} preflight={pre({ free_bytes: 10 })} />);
    expect(screen.getByText(/low disk space/i)).toBeTruthy();
  });

  it("calls onMerge when enabled", () => {
    const onMerge = vi.fn();
    render(<MergeSheet {...base} onMerge={onMerge} preflight={pre({})} />);
    fireEvent.click(screen.getByRole("button", { name: /merge 2 files/i }));
    expect(onMerge).toHaveBeenCalled();
  });

  it("shows why the preflight failed and keeps Merge disabled", () => {
    render(<MergeSheet {...base} preflight={undefined} preflightError="Could not read gone.mp4" />);
    expect(screen.getByText(/could not read gone\.mp4/i)).toBeTruthy();
    const btn = screen.getByRole("button", { name: /merge 2 files/i }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
  });

  it("offers an Encode on CPU switch only when a re-encode is needed", () => {
    const onForceCpuChange = vi.fn();
    const { rerender } = render(
      <MergeSheet {...base} onForceCpuChange={onForceCpuChange} preflight={pre({})} />,
    );
    expect(screen.queryByLabelText(/encode on cpu/i)).toBeNull();
    rerender(
      <MergeSheet
        {...base}
        onForceCpuChange={onForceCpuChange}
        preflight={pre({ verdict: "reencode" })}
      />,
    );
    fireEvent.click(screen.getByLabelText(/encode on cpu/i));
    expect(onForceCpuChange).toHaveBeenCalledWith(true);
  });
});

describe("MergeSheet audio tracks", () => {
  Element.prototype.scrollIntoView = () => {};
  const track = (ordinal: number, language: string | null, isDefault = false) => ({
    ordinal,
    language,
    title: null,
    default: isDefault,
    codec: "aac",
    channels: 2,
  });
  const withTracks = () => {
    const p = pre({});
    p.files[0] = {
      ...p.files[0]!,
      audio_tracks: [track(0, "jpn", true), track(1, null)],
      audio_track: 0,
    };
    p.files[1] = { ...p.files[1]!, audio_tracks: [track(0, "eng")], audio_track: 0 };
    return p;
  };
  const picker = () => screen.getByRole("combobox", { name: "Audio track of a.mp4" });

  it("offers a choice only where a file has more than one track", () => {
    render(<MergeSheet {...base} preflight={withTracks()} />);
    expect(picker().textContent).toBe("Japanese ★");
    expect(screen.queryByRole("combobox", { name: "Audio track of b.mp4" })).toBeNull();
    expect(screen.getByText("(one track)")).toBeTruthy();
  });

  it("reads an untagged track as English and reports the pick", () => {
    const onPickAudio = vi.fn();
    render(<MergeSheet {...base} onPickAudio={onPickAudio} preflight={withTracks()} />);
    fireEvent.keyDown(picker(), { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("option", { name: "English (untagged)" }));
    expect(onPickAudio).toHaveBeenCalledWith(1, 1);
  });

  it("shows the track picked over the preselected one", () => {
    render(<MergeSheet {...base} audioPicks={{ 1: 1 }} preflight={withTracks()} />);
    expect(picker().textContent).toBe("English (untagged)");
  });
});

describe("MergeSheet subtitles", () => {
  it("offers Keep subtitles, off, and says what joining them will lose", () => {
    const onKeepSubtitlesChange = vi.fn();
    const { rerender } = render(
      <MergeSheet {...base} onKeepSubtitlesChange={onKeepSubtitlesChange} preflight={pre({})} />,
    );
    const toggle = screen.getByRole("switch", { name: "Keep subtitles" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(toggle);
    expect(onKeepSubtitlesChange).toHaveBeenCalledWith(true);

    rerender(
      <MergeSheet
        {...base}
        keepSubtitles
        preflight={pre({ subtitle_notes: ["Subtitle styling will be lost"] })}
      />,
    );
    expect(screen.getByText("Subtitle styling will be lost")).toBeTruthy();
  });
});

describe("MergeSheet order", () => {
  Element.prototype.scrollIntoView = () => {};
  const openSort = () =>
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Sort order" }), { key: "ArrowDown" });

  it("holds every sort choice in a dropdown, with Reverse beside it", () => {
    const onReverse = vi.fn();
    render(<MergeSheet {...base} onReverse={onReverse} preflight={pre({})} />);
    expect(screen.queryByRole("radio")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reverse" }));
    expect(onReverse).toHaveBeenCalledOnce();
    openSort();
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Name",
      "Duration",
      "Content date",
      "Added to library",
      "Date modified",
    ]);
  });

  it("reports the order picked and shows the one in force", () => {
    const onSort = vi.fn();
    const { rerender } = render(<MergeSheet {...base} onSort={onSort} preflight={pre({})} />);
    openSort();
    fireEvent.click(screen.getByRole("option", { name: "Added to library" }));
    expect(onSort).toHaveBeenCalledWith("added");
    rerender(<MergeSheet {...base} sortMode="added" preflight={pre({})} />);
    expect(screen.getByRole("combobox", { name: "Sort order" }).textContent).toBe(
      "Added to library",
    );
  });
});
