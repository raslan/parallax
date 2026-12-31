// @vitest-environment jsdom
import type { ReactElement } from "react";
import { cleanup, fireEvent, render as renderBare, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { OptionsStep } from "./OptionsStep";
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
  preflight: undefined,
  preflightError: null,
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
  forceCpu: false,
  onForceCpuChange: vi.fn(),
  outputDir: null,
  onOutputDirChange: vi.fn(),
  keepSubtitles: false,
  onKeepSubtitlesChange: vi.fn(),
};

describe("OptionsStep", () => {
  it("shows the output folder and changes it", async () => {
    vi.mocked(api.fsBrowse).mockResolvedValue({ path: "/lib", parent: "/", dirs: [] });
    const onOutputDirChange = vi.fn();
    render(<OptionsStep {...base} onOutputDirChange={onOutputDirChange} preflight={pre({})} />);
    expect(screen.getByText("/lib")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    const select = await screen.findByRole<HTMLButtonElement>("button", { name: 'Select "lib"' });
    await waitFor(() => expect(select.disabled).toBe(false));
    fireEvent.click(select);
    expect(onOutputDirChange).toHaveBeenCalledWith("/lib");
  });

  it("shows the re-encode controls only when a re-encode is needed", () => {
    const { rerender } = render(<OptionsStep {...base} preflight={pre({})} />);
    expect(screen.queryByText(/quality \(crf\)/i)).toBeNull();
    rerender(<OptionsStep {...base} preflight={pre({ verdict: "reencode" })} />);
    expect(screen.getByText(/quality \(crf\)/i)).toBeTruthy();
  });

  it("warns of a name already taken", () => {
    render(<OptionsStep {...base} preflight={pre({ name_conflict: true })} />);
    expect(screen.getByText("joined.mp4 already exists in the output folder")).toBeTruthy();
  });

  it("warns when free disk space is short", () => {
    render(<OptionsStep {...base} preflight={pre({ free_bytes: 10 })} />);
    expect(screen.getByText(/low disk space/i)).toBeTruthy();
  });

  it("offers an Encode on CPU switch only when a re-encode is needed", () => {
    const onForceCpuChange = vi.fn();
    const { rerender } = render(
      <OptionsStep {...base} onForceCpuChange={onForceCpuChange} preflight={pre({})} />,
    );
    expect(screen.queryByLabelText(/encode on cpu/i)).toBeNull();
    rerender(
      <OptionsStep
        {...base}
        onForceCpuChange={onForceCpuChange}
        preflight={pre({ verdict: "reencode" })}
      />,
    );
    fireEvent.click(screen.getByLabelText(/encode on cpu/i));
    expect(onForceCpuChange).toHaveBeenCalledWith(true);
  });
});

describe("OptionsStep subtitles", () => {
  it("offers Keep subtitles, off, and says what joining them will lose", () => {
    const onKeepSubtitlesChange = vi.fn();
    const { rerender } = render(
      <OptionsStep {...base} onKeepSubtitlesChange={onKeepSubtitlesChange} preflight={pre({})} />,
    );
    const toggle = screen.getByRole("switch", { name: "Keep subtitles" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(toggle);
    expect(onKeepSubtitlesChange).toHaveBeenCalledWith(true);

    rerender(
      <OptionsStep
        {...base}
        keepSubtitles
        preflight={pre({ subtitle_notes: ["Subtitle styling will be lost"] })}
      />,
    );
    expect(screen.getByText("Subtitle styling will be lost")).toBeTruthy();
  });
});
