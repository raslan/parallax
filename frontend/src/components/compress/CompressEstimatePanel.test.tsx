// @vitest-environment jsdom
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

function renderPanel(showSpeed: boolean) {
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
