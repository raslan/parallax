// @vitest-environment jsdom
import type { ComponentProps } from "react";
import type { VideoFile } from "@/types/file";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CompressEstimatePanel } from "./CompressEstimatePanel";

afterEach(cleanup);

// Radix sliders measure themselves with ResizeObserver, which jsdom lacks.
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
      libraries={[]}
      libraryId={null}
      onLibraryChange={noop}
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
      audio={{ mode: "auto", quality: "medium", stereo: false }}
      onAudioChange={noop}
      files={null}
      selectedCount={0}
      libraryTotalSize={0}
      libraryEstSize={0}
      librarySavingsPct={0}
      totalSourceSize={0}
      totalEstSize={0}
      totalSavingsPct={0}
      libraryRoughFiles={0}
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
      libraryTotalSize: 1000,
      libraryEstSize: 1100,
      librarySavingsPct: -10,
    });
    expect(screen.getByText(/About the same size/)).toBeTruthy();
    expect(screen.queryByText(/would grow/)).toBeNull();
  });

  it("warns when the files would grow outside the band", () => {
    renderPanel(true, {
      files: ONE_FILE,
      libraryTotalSize: 1000,
      libraryEstSize: 1500,
      librarySavingsPct: -50,
    });
    expect(screen.getByText(/Files would grow 50%/)).toBeTruthy();
  });

  it("says when some of the figures are rough guesses", () => {
    renderPanel(true, {
      files: ONE_FILE,
      libraryTotalSize: 1000,
      libraryEstSize: 400,
      librarySavingsPct: 60,
      libraryRoughFiles: 1,
    });
    expect(screen.getByText(/60% reduction/)).toBeTruthy();
    expect(screen.getByText(/includes rough guesses/)).toBeTruthy();
  });
});
