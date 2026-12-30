// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { CompressSettingsState } from "@/hooks/useCompressSettings";
import { DEFAULT_AUDIO_PICK } from "@/lib/compressAudio";
import { compressSettingsLine } from "@/lib/compressLine";
import { CompressSettings } from "./CompressSettings";
import { CompressTotals } from "./CompressTotals";

afterEach(cleanup);

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

const codecs = [
  {
    id: "hevc",
    label: "HEVC (H.265)",
    encoder: "libx265",
    default_crf: 28,
    crf_min: 0,
    crf_max: 51,
    description: "Small files",
  },
];

const state = (over: Partial<CompressSettingsState> = {}) =>
  ({
    codecs,
    codec: "hevc",
    setCodec: vi.fn(),
    speed: "medium",
    setSpeed: vi.fn(),
    showSpeed: true,
    crf: 28,
    setCrf: vi.fn(),
    crfRange: { min: 0, max: 51 },
    keepOriginal: true,
    setKeepOriginal: vi.fn(),
    resolutions: [
      { id: "original", label: "Original", max_short_side: null },
      { id: "1080p", label: "1080p", max_short_side: 1080 },
    ],
    maxResolution: "original",
    setMaxResolution: vi.fn(),
    audioOptions: undefined,
    audio: DEFAULT_AUDIO_PICK,
    setAudio: vi.fn(),
    copying: false,
    nothingToDo: false,
    ...over,
  }) as CompressSettingsState;

const everything = {
  sections: { isOpen: () => true, setOpen: () => {} },
} as unknown as Parameters<typeof CompressSettings>[0]["drawer"];

function show(
  over: Partial<CompressSettingsState> = {},
  props: Partial<Parameters<typeof CompressSettings>[0]> = {},
) {
  const settings = state(over);
  render(
    <TooltipProvider>
      <CompressSettings
        settings={settings}
        drawer={everything}
        combineCounts={null}
        combineError={null}
        {...props}
      />
    </TooltipProvider>,
  );
  return settings;
}

describe("CompressSettings", () => {
  it("has every setting, with its wording and the direction of the quality slider", () => {
    show();
    for (const text of [
      "Target codec",
      "via libx265",
      "Encoding speed",
      "Slower = smaller file, more time.",
      "Quality (CRF)",
      "Lower = better quality, larger file. Each +6 roughly halves the bitrate.",
      "(High quality)",
      "0 — lossless",
      "51 — smallest",
      "Max resolution",
      "Audio",
      "Keep originals",
      "Move source to _originals/ before replacing — restore or free space later",
    ])
      expect(screen.getAllByText(text).length).toBeGreaterThan(0);
  });

  it("hides the encoding speed for QSV and VAAPI, which have none", () => {
    show({ showSpeed: false });
    expect(screen.queryByText("Encoding speed")).toBeNull();
  });

  it("hides the picture settings while copying the video", () => {
    show({ copying: true, showSpeed: false });
    expect(screen.queryByText("Quality (CRF)")).toBeNull();
    expect(screen.queryByText("Max resolution")).toBeNull();
    expect(screen.getByText("Audio")).toBeTruthy();
  });

  it("says its settings on one line", () => {
    expect(compressSettingsLine(state())).toBe("HEVC (H.265), CRF 28, medium, audio Auto");
    expect(
      compressSettingsLine(
        state({
          showSpeed: false,
          maxResolution: "1080p",
          audio: { ...DEFAULT_AUDIO_PICK, combine: true, repair: true },
        }),
      ),
    ).toBe("HEVC (H.265), CRF 28, max 1080p, audio Auto, combine tracks, repair audio");
  });
});

describe("CompressTotals", () => {
  const none = { count: 0, size: 0, estimated: 0, rough: 0 };
  const view = { count: 1, size: 1000, estimated: 400, rough: 0 };

  it("speaks for every file in view until some are selected", () => {
    render(<CompressTotals view={view} selected={none} />);
    expect(screen.getByText("if all selected")).toBeTruthy();
    expect(screen.getByText(/60% reduction/)).toBeTruthy();
    cleanup();
    render(<CompressTotals view={view} selected={{ ...view, estimated: 200 }} />);
    expect(screen.getByText("for selection")).toBeTruthy();
    expect(screen.getByText(/80% reduction/)).toBeTruthy();
  });

  it("says the output is about the same, without a warning, inside the band", () => {
    render(<CompressTotals view={{ ...view, estimated: 1100 }} selected={none} />);
    expect(screen.getByText(/About the same size/)).toBeTruthy();
    expect(screen.queryByText(/would grow/)).toBeNull();
  });

  it("warns when the files would grow outside the band", () => {
    render(<CompressTotals view={{ ...view, estimated: 1500 }} selected={none} />);
    expect(screen.getByText(/Files would grow 50%/)).toBeTruthy();
  });

  it("says when some of the figures are rough guesses", () => {
    render(<CompressTotals view={{ ...view, rough: 1 }} selected={none} />);
    expect(screen.getByText(/60% reduction.*includes rough guesses/)).toBeTruthy();
  });
});

describe("CompressSettings: repair audio", () => {
  const audioOptions = {
    modes: ["auto", "copy", "reencode"],
    qualities: [{ id: "medium", kbps: 192 }],
    web_safe_codecs: ["aac"],
  };
  const copying = { ...DEFAULT_AUDIO_PICK, mode: "copy" };

  it("ticks the option without touching the other audio picks", () => {
    const { setAudio } = show({ audio: copying });

    fireEvent.click(screen.getByRole("checkbox", { name: "Repair audio" }));

    expect(setAudio).toHaveBeenCalledWith({ ...copying, repair: true });
    expect(screen.getByText(/replaced with\s+silence/)).toBeTruthy();
  });

  it("offers the quality in Copy mode only while repairing", () => {
    show({ audioOptions, audio: copying });
    expect(screen.queryByText("Surround tracks")).toBeNull();
    cleanup();

    show({ audioOptions, audio: { ...copying, repair: true } });
    expect(screen.getByText("Surround tracks")).toBeTruthy();
  });
});

describe("CompressSettings: combine audio tracks", () => {
  const combining = { ...DEFAULT_AUDIO_PICK, combine: true };
  const box = () => screen.getByRole("checkbox", { name: "Combine audio tracks" });

  it("ticks the option without touching the other audio picks", () => {
    const { setAudio } = show();

    fireEvent.click(box());

    expect(setAudio).toHaveBeenCalledWith(combining);
    expect(screen.queryByText(/will be combined/)).toBeNull();
  });

  it("is offered in Copy mode too, and says how many files it applies to", () => {
    show(
      { audio: { ...combining, mode: "copy" } },
      { combineCounts: { combined: 30, skipped: 13 } },
    );

    expect(box().getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("30 will be combined, 13 skipped (languages differ)")).toBeTruthy();
  });

  it("does not promise in Copy mode's hint that every track is left as it is", async () => {
    show({ codecs: [] });

    // Auto, Copy, Re-encode: the only options with a hint here.
    fireEvent.focus(screen.getAllByRole("button", { name: "About this option" })[1]!);

    expect((await screen.findByRole("tooltip")).textContent).toBe(
      "Leaves every audio track as it is, unless it is combined or repaired below.",
    );
  });

  it("says why when the files cannot be counted", () => {
    show({ audio: combining }, { combineError: "No connection" });

    expect(screen.getByRole("alert").textContent).toBe("No connection");
  });
});
