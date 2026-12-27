// @vitest-environment jsdom
import type { ComponentProps } from "react";
import type { VideoFile } from "@/types/file";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DEFAULT_AUDIO_PICK } from "@/lib/compressAudio";
import { CompressEstimatePanel } from "./CompressEstimatePanel";

afterEach(cleanup);

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

function renderPanel(
  showSpeed: boolean,
  over: Partial<ComponentProps<typeof CompressEstimatePanel>> = {},
) {
  const noop = vi.fn();
  render(
    <CompressEstimatePanel
      codecs={[]}
      codec="hevc"
      onCodecChange={noop}
      speed="medium"
      onSpeedChange={noop}
      showSpeed={showSpeed}
      crf={28}
      onCrfChange={noop}
      crfRange={{ min: 0, max: 51 }}
      keepOriginal
      onKeepOriginalChange={noop}
      resolutions={[]}
      maxResolution="original"
      onMaxResolutionChange={noop}
      audioOptions={undefined}
      audio={DEFAULT_AUDIO_PICK}
      onAudioChange={noop}
      combineCounts={null}
      combineError={null}
      files={null}
      selectedCount={0}
      viewTotalSize={0}
      viewEstSize={0}
      viewSavingsPct={0}
      totalSourceSize={0}
      totalEstSize={0}
      totalSavingsPct={0}
      viewRoughFiles={0}
      totalRoughFiles={0}
      {...over}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /CRF 28/ }));
}

describe("CompressEstimatePanel speed block", () => {
  it("shows the encoding speed choice when the encoder has presets", () => {
    renderPanel(true);
    expect(screen.getByText("Encoding speed")).toBeTruthy();
  });

  it("hides it for QSV and VAAPI, which have none", () => {
    renderPanel(false);
    expect(screen.queryByText("Encoding speed")).toBeNull();
  });
});

const ONE_FILE = [{ id: 1 }] as VideoFile[];

describe("CompressEstimatePanel savings card", () => {
  it("says the output is about the same, without a warning, inside the band", () => {
    renderPanel(true, {
      files: ONE_FILE,
      viewTotalSize: 1000,
      viewEstSize: 1100,
      viewSavingsPct: -10,
    });
    expect(screen.getByText(/About the same size/)).toBeTruthy();
    expect(screen.queryByText(/would grow/)).toBeNull();
  });

  it("warns when the files would grow outside the band", () => {
    renderPanel(true, {
      files: ONE_FILE,
      viewTotalSize: 1000,
      viewEstSize: 1500,
      viewSavingsPct: -50,
    });
    expect(screen.getByText(/Files would grow 50%/)).toBeTruthy();
  });

  it("says when some of the figures are rough guesses", () => {
    renderPanel(true, {
      files: ONE_FILE,
      viewTotalSize: 1000,
      viewEstSize: 400,
      viewSavingsPct: 60,
      viewRoughFiles: 1,
    });
    expect(screen.getByText(/60% reduction/)).toBeTruthy();
    expect(screen.getByText(/includes rough guesses/)).toBeTruthy();
  });
});

describe("CompressEstimatePanel repair audio", () => {
  const audioOptions = {
    modes: ["auto", "copy", "reencode"],
    qualities: [{ id: "medium", kbps: 192 }],
    web_safe_codecs: ["aac"],
  };
  const copying = { ...DEFAULT_AUDIO_PICK, mode: "copy" };

  it("ticks the option without touching the other audio picks", () => {
    const onAudioChange = vi.fn();
    renderPanel(true, { audio: copying, onAudioChange });

    fireEvent.click(screen.getByRole("checkbox", { name: "Repair audio" }));

    expect(onAudioChange).toHaveBeenCalledWith({ ...copying, repair: true });
    expect(screen.getByText(/replaced with\s+silence/)).toBeTruthy();
  });

  it("offers the quality in Copy mode only while repairing", () => {
    renderPanel(true, { audioOptions, audio: copying });
    expect(screen.queryByText("Surround tracks")).toBeNull();
    cleanup();

    renderPanel(true, { audioOptions, audio: { ...copying, repair: true } });
    expect(screen.getByText("Surround tracks")).toBeTruthy();
  });
});

describe("CompressEstimatePanel combine audio tracks", () => {
  const combining = { ...DEFAULT_AUDIO_PICK, combine: true };
  const box = () => screen.getByRole("checkbox", { name: "Combine audio tracks" });

  it("ticks the option without touching the other audio picks", () => {
    const onAudioChange = vi.fn();
    renderPanel(true, { onAudioChange });

    fireEvent.click(box());

    expect(onAudioChange).toHaveBeenCalledWith(combining);
    expect(screen.queryByText(/will be combined/)).toBeNull();
  });

  it("is offered in Copy mode too, and says how many files it applies to", () => {
    renderPanel(true, {
      audio: { ...combining, mode: "copy" },
      combineCounts: { combined: 30, skipped: 13 },
    });

    expect(box().getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("30 will be combined, 13 skipped (languages differ)")).toBeTruthy();
  });

  it("does not promise in Copy mode's hint that every track is left as it is", async () => {
    renderPanel(true);

    // Auto, Copy, Re-encode: the only options with a hint here.
    fireEvent.focus(screen.getAllByRole("button", { name: "About this option" })[1]!);

    expect((await screen.findByRole("tooltip")).textContent).toBe(
      "Leaves every audio track as it is, unless it is combined or repaired below.",
    );
  });

  it("says why when the files cannot be counted", () => {
    renderPanel(true, { audio: combining, combineError: "No connection" });

    expect(screen.getByRole("alert").textContent).toBe("No connection");
  });
});
