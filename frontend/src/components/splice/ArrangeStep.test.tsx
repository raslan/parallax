// @vitest-environment jsdom
import type { ReactElement } from "react";
import { cleanup, fireEvent, render as renderBare, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ArrangeStep } from "./ArrangeStep";
import { VIDEO_SORTS } from "@/lib/fileSort";
import type { VideoFile } from "@/types/file";
import type { SplicePreflight } from "@/types/splice";

vi.mock("@/components/VideoThumbnail", () => ({ VideoThumbnail: () => <div /> }));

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
  files: [file(1, "a.mp4"), file(2, "b.mp4")],
  foundId: null,
  referenceId: null,
  onReferenceChange: vi.fn(),
  sortMode: null,
  sortDir: "asc" as const,
  onSort: vi.fn(),
  onSortDir: vi.fn(),
  onReverse: vi.fn(),
  onMove: vi.fn(),
  onRemove: vi.fn(),
  preflightError: null,
  outputDir: null,
  onOutputDirChange: vi.fn(),
  audioPicks: {},
  onPickAudio: vi.fn(),
};

describe("ArrangeStep", () => {
  it("offers the default folder again when the chosen one fails the preflight", () => {
    const onOutputDirChange = vi.fn();
    render(
      <ArrangeStep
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

  it("shows the stream-copy banner when compatible", () => {
    render(<ArrangeStep {...base} preflight={pre({})} />);
    expect(screen.getByText(/stream copy/i)).toBeTruthy();
  });

  it("shows re-encode banner and reasons when files mismatch", () => {
    const p = pre({ verdict: "reencode" });
    p.files[1]!.reasons = ["resolution 1280×720 ≠ 1920×1080"];
    render(<ArrangeStep {...base} preflight={p} />);
    expect(screen.getByText(/re-encode needed/i)).toBeTruthy();
    expect(screen.getByText(/resolution 1280×720/)).toBeTruthy();
  });

  it("shows why the preflight failed", () => {
    render(
      <ArrangeStep {...base} preflight={undefined} preflightError="Could not read gone.mp4" />,
    );
    expect(screen.getByText(/could not read gone\.mp4/i)).toBeTruthy();
  });

  it("offers the star only when re-encoding", () => {
    const { rerender } = render(<ArrangeStep {...base} preflight={pre({})} />);
    expect(screen.queryByRole("button", { name: /reference format/i })).toBeNull();
    rerender(<ArrangeStep {...base} preflight={pre({ verdict: "reencode" })} />);
    expect(screen.getByRole("button", { name: "Reference format" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Use as reference format" }));
    expect(base.onReferenceChange).toHaveBeenCalledWith(2);
  });
});

describe("ArrangeStep audio tracks", () => {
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
    render(<ArrangeStep {...base} preflight={withTracks()} />);
    expect(picker().textContent).toBe("Japanese ★");
    expect(screen.queryByRole("combobox", { name: "Audio track of b.mp4" })).toBeNull();
    expect(screen.getByText("(one track)")).toBeTruthy();
  });

  it("reads an untagged track as English and reports the pick", () => {
    const onPickAudio = vi.fn();
    render(<ArrangeStep {...base} onPickAudio={onPickAudio} preflight={withTracks()} />);
    fireEvent.keyDown(picker(), { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("option", { name: "English (untagged)" }));
    expect(onPickAudio).toHaveBeenCalledWith(1, 1);
  });

  it("shows the track picked over the preselected one", () => {
    render(<ArrangeStep {...base} audioPicks={{ 1: 1 }} preflight={withTracks()} />);
    expect(picker().textContent).toBe("English (untagged)");
  });
});

describe("ArrangeStep order", () => {
  Element.prototype.scrollIntoView = () => {};
  const openSort = () =>
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Sort order" }), { key: "ArrowDown" });

  it("offers the library pages' sorts in a dropdown", () => {
    render(<ArrangeStep {...base} preflight={pre({})} />);
    openSort();
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(
      VIDEO_SORTS.map((s) => s.label),
    );
  });

  it("reverses an order made by hand, and turns a sorted one with the direction button", () => {
    const onReverse = vi.fn();
    const onSortDir = vi.fn();
    const props = { ...base, onReverse, onSortDir, preflight: pre({}) };
    const { rerender } = render(<ArrangeStep {...props} />);
    expect(screen.queryByRole("button", { name: /Ascending|Descending/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reverse" }));
    expect(onReverse).toHaveBeenCalledOnce();

    rerender(<ArrangeStep {...props} sortMode="size" sortDir="desc" />);
    expect(screen.queryByRole("button", { name: "Reverse" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Descending/ }));
    expect(onSortDir).toHaveBeenCalledOnce();
  });

  it("reports the order picked and shows the one in force", () => {
    const onSort = vi.fn();
    const { rerender } = render(<ArrangeStep {...base} onSort={onSort} preflight={pre({})} />);
    openSort();
    fireEvent.click(screen.getByRole("option", { name: "Added to library" }));
    expect(onSort).toHaveBeenCalledWith("added");
    rerender(<ArrangeStep {...base} sortMode="added" preflight={pre({})} />);
    expect(screen.getByRole("combobox", { name: "Sort order" }).textContent).toBe(
      "Added to library",
    );
  });
});
