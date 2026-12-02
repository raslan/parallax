import { describe, expect, it } from "vitest";
import { estimateLabel, estimateVideoSize, type EstimateInput } from "./compressEstimate";

// A 100 MB 1080p25 HEVC file at 2.5 Mbit/s: density 2.5e6 / (1920 · 1080 · 25) = 0.048225, so the
// fitted ratio at the anchor setting (35) on NVENC is exp(-3.6743 - 0.8609 · ln 0.048225) = 0.34502.
// Every expected number below was worked out by hand from that, not read back from the code.
const NVENC_AT_ANCHOR = 34_501_686;

const FILE: EstimateInput = {
  size: 100_000_000,
  codecName: "hevc",
  videoBitrate: 2_500_000,
  width: 1920,
  height: 1080,
  fps: 25,
  duration: null,
  targetCodec: "hevc",
  crf: 35,
  speed: "medium",
  maxShortSide: null,
  audioBefore: 0,
  audioAfter: 0,
};
const NVENC = { hevc: "nvenc", h264: "software", av1: "software" };

function bytes(
  patch: Partial<EstimateInput>,
  families: Record<string, string> | undefined = NVENC,
) {
  return estimateVideoSize({ ...FILE, ...patch }, families).bytes;
}

describe("estimateVideoSize, density model", () => {
  it("gives the fitted ratio at the anchor setting on NVENC", () => {
    const got = estimateVideoSize(FILE, NVENC);
    expect(got.rough).toBe(false);
    expect(Math.abs(got.bytes - NVENC_AT_ANCHOR)).toBeLessThanOrEqual(1);
  });

  it("follows the measured curve: setting 28 is 2.32x the anchor", () => {
    expect(bytes({ crf: 28 })).toBeCloseTo(NVENC_AT_ANCHOR * 2.32, -1);
  });

  it("interpolates between measured points in ln(size)", () => {
    // setting 25 sits 5/8 of the way from (20, 6.75) to (28, 2.32): 3.4627 relative to q35's 1.0
    expect(bytes({ crf: 25 }) / NVENC_AT_ANCHOR).toBeCloseTo(3.4627, 3);
  });

  it("uses the fast preset's factor on NVENC only", () => {
    expect(bytes({ speed: "fast" })).toBeCloseTo(NVENC_AT_ANCHOR * 1.14, -1);
    expect(bytes({ speed: "fast" }, { hevc: "qsv" })).toBe(
      bytes({ speed: "medium" }, { hevc: "qsv" }),
    );
  });

  it("makes QSV 1.48x NVENC at the anchor", () => {
    expect(bytes({}, { hevc: "qsv" })).toBeCloseTo(NVENC_AT_ANCHOR * 1.48, -1);
  });

  it("reads QSV's own curve: setting 42 is 1/2.09 of its anchor size", () => {
    expect(bytes({ crf: 42 }, { hevc: "qsv" })).toBeCloseTo((NVENC_AT_ANCHOR * 1.48) / 2.09, -1);
  });

  it("reads VAAPI's curve: setting 34 is 2.15 over the 1.9273 at setting 35", () => {
    expect(bytes({ crf: 34 }, { hevc: "vaapi" }) / NVENC_AT_ANCHOR).toBeCloseTo(
      1.33 * (2.15 / 1.92729),
      3,
    );
  });

  it("scales with the downscale a short-side cap causes", () => {
    // 1080 -> 540 is a quarter of the pixels
    expect(bytes({ maxShortSide: 540 })).toBeCloseTo(NVENC_AT_ANCHOR * 0.25, -1);
  });

  it("takes the audio out first and adds it back as the audio pick makes it", () => {
    const got = bytes({ audioBefore: 8_000_000, audioAfter: 4_800_000 });
    expect(got).toBeCloseTo(92_000_000 * (NVENC_AT_ANCHOR / 100_000_000) + 4_800_000, -1);
  });

  it("finds the video bitrate from the container when the file has none", () => {
    // 100 MB over 320 s is 2.5 Mbit/s, the same density as the explicit bitrate
    expect(bytes({ videoBitrate: null, duration: 320 })).toBe(bytes({}));
  });
});

describe("estimateVideoSize, rough fallback", () => {
  const rough = (patch: Partial<EstimateInput>, families: Record<string, string> = NVENC) =>
    estimateVideoSize({ ...FILE, ...patch }, families);

  it("uses the flat table for a non-HEVC target", () => {
    const got = rough({ targetCodec: "h264", codecName: "h264", crf: 23 });
    expect(got).toEqual({ bytes: 100_000_000, rough: true });
  });

  it("uses the flat table for a software or AMF encoder", () => {
    expect(rough({}, { hevc: "software" }).rough).toBe(true);
    expect(rough({}, { hevc: "amf" }).rough).toBe(true);
  });

  it("uses the flat table for an unmodelled source codec", () => {
    expect(rough({ codecName: "mpeg4" }).rough).toBe(true);
  });

  it("uses the flat table before the encoder families have loaded", () => {
    expect(estimateVideoSize({ ...FILE, codecName: "h264", crf: 28 }, undefined)).toEqual({
      bytes: 55_000_000,
      rough: true,
    });
  });

  it("ignores the speed on QSV and VAAPI, where the page hides the choice", () => {
    const at = (speed: string) =>
      rough({ targetCodec: "h264", codecName: "h264", crf: 23, speed }, { h264: "qsv" }).bytes;
    expect(at("fast")).toBe(at("medium"));
    const sw = (speed: string) =>
      rough({ targetCodec: "h264", codecName: "h264", crf: 23, speed }, { h264: "software" }).bytes;
    expect(sw("fast")).toBeGreaterThan(sw("medium"));
  });

  it("never returns NaN when the bitrate, fps or duration are missing", () => {
    for (const patch of [{ videoBitrate: null }, { fps: null }, { width: null }]) {
      const got = rough({ ...patch, duration: null });
      expect(Number.isFinite(got.bytes)).toBe(true);
      expect(got.bytes).toBeGreaterThan(0);
    }
  });

  it("is zero for an empty file", () => {
    expect(estimateVideoSize({ ...FILE, size: 0 }, NVENC)).toEqual({ bytes: 0, rough: false });
  });
});

describe("estimateLabel", () => {
  it("says about the same inside the 0.85 to 1.15 band", () => {
    expect(estimateLabel(1000, 1000)).toEqual({ text: "About the same", tone: "same" });
    expect(estimateLabel(860, 1000).tone).toBe("same");
    expect(estimateLabel(1140, 1000).tone).toBe("same");
  });

  it("gives the change in percent outside it", () => {
    expect(estimateLabel(500, 1000)).toEqual({ text: "-50%", tone: "shrink" });
    expect(estimateLabel(1500, 1000)).toEqual({ text: "+50%", tone: "grow" });
  });

  it("shows a dash for an empty file", () => {
    expect(estimateLabel(0, 0)).toEqual({ text: "—", tone: "none" });
  });
});
