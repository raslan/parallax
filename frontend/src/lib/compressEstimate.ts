import type { EncoderFamilies } from "@/types/compress";
import { ESTIMATOR_FIT, type EstimatorFit } from "./estimatorFit";

// The size estimate for video Compress, worked out in the page from the file's own numbers.
//
// A HEVC target from a modelled source codec on a profiled encoder uses the density model: the
// source's bitrate per pixel per frame tells how much a re-encode can save, and the encoder's own
// curve tells how the quality setting moves it. When the file has Compression Estimators (its
// mean quantizer and packet share, measured from its stream) and its codec has a fit, the first
// factor also takes those, which is closer on short clips. Anything else uses the flat per-codec
// table and is reported as rough.

/** Fitted on a set of re-encodes: size ratio at the anchor setting = exp(a + b·ln(density)). */
const SOURCE_FIT: Record<string, { a: number; b: number }> = {
  vp9: { a: -0.3186, b: -0.1127 },
  hevc: { a: -3.6743, b: -0.8609 },
  h264: { a: -3.2997, b: -0.6865 },
};
const RATIO_MIN = 0.05;
const RATIO_MAX = 3.0;

/** The quality setting at which `multiplier` and `SOURCE_FIT` were measured. */
const ANCHOR = 35;

type Profile = {
  /** Size at the anchor setting relative to NVENC's. */
  multiplier: number;
  /** [quality setting, size relative to the anchor], measured. The setting is the page's number
   * (NVENC-equivalent), so QSV's and VAAPI's own scales are already folded in. */
  curve: [number, number][];
  /** Encoders without speed presets give the same size at any speed. */
  speed: Record<string, number>;
};
const FLAT_SPEED = { slow: 1, medium: 1, fast: 1 };
const PROFILES: Record<string, Profile> = {
  nvenc: {
    multiplier: 1.0,
    curve: [
      [20, 6.75],
      [28, 2.32],
      [35, 1.0],
      [40, 0.59],
      [45, 0.36],
    ],
    speed: { slow: 1, medium: 1, fast: 1.14 },
  },
  qsv: {
    multiplier: 1.48,
    curve: [
      [27, 5.19],
      [35, 2.09],
      [42, 1.0],
      [47, 0.7],
      [52, 0.44],
    ],
    speed: FLAT_SPEED,
  },
  vaapi: {
    multiplier: 1.33,
    curve: [
      [26, 6.44],
      [34, 2.15],
      [41, 1.0],
      [46, 0.6],
      [51, 0.39],
    ],
    speed: FLAT_SPEED,
  },
};

// The flat per-codec table, used when the density model cannot be (rough estimates).
const SRC_EFF: Record<string, number> = {
  h264: 1.0,
  hevc: 0.55,
  av1: 0.45,
  vp9: 0.55,
  vp8: 0.85,
  mpeg2video: 1.5,
  mpeg4: 1.2,
  wmv2: 1.4,
  wmv3: 1.2,
  msmpeg4v3: 1.3,
  flv1: 1.3,
};
const TGT_EFF: Record<string, number> = { h264: 1.0, hevc: 0.55, av1: 0.45 };
const DEFAULT_CRF: Record<string, number> = { h264: 23, hevc: 28, av1: 35 };
// Slower preset = encoder spends more time finding efficient compression at same CRF
const SPEED_FACTOR: Record<string, number> = { slow: 0.92, medium: 1.0, fast: 1.08 };

export type EstimateInput = {
  size: number;
  codecName: string | null;
  videoBitrate: number | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  duration: number | null;
  /** Compression Estimators, null until measured. */
  qpMean?: number | null;
  packetShare?: number | null;
  targetCodec: string;
  crf: number;
  speed: string;
  maxShortSide: number | null;
  audioBefore: number;
  audioAfter: number;
};

/** Pixel-area ratio of the downscale a short-side cap causes (1 when none). */
function resolutionScaleFactor(
  width: number | null,
  height: number | null,
  maxShortSide: number | null,
): number {
  if (!maxShortSide || !width || !height) return 1;
  const shortSide = Math.min(width, height);
  if (shortSide <= maxShortSide) return 1;
  const scale = maxShortSide / shortSide;
  return scale * scale;
}

function sourceDensity(
  bitrate: number | null,
  width: number | null,
  height: number | null,
  fps: number | null,
): number | null {
  if (!bitrate || !width || !height || !fps) return null;
  if (Math.min(bitrate, width, height, fps) <= 0) return null;
  return bitrate / (width * height * fps);
}

type Measured = { qp: number; packetShare: number; duration: number };

/** The estimators tier's ratio, or "outside" when the file lies beyond what the fit saw, or null
 * when there is no fit or no measurement to use. */
function estimatorRatio(
  fit: EstimatorFit | undefined,
  density: number | null,
  m: Measured | null,
): number | "outside" | null {
  if (!fit || density === null || !m || m.duration <= 0 || m.packetShare <= 0) return null;
  const [dMin, dMax] = fit.range.density;
  const [qMin, qMax] = fit.range.qp;
  if (density < dMin || density > dMax || m.qp < qMin || m.qp > qMax) return "outside";
  const [b0, b1, b2, b3, b4] = fit.b;
  const ln =
    b0 +
    b1 * Math.log(density) +
    b2 * m.qp +
    b3 * Math.log(m.duration) +
    b4 * Math.log(m.packetShare);
  return Math.min(Math.max(Math.exp(ln), RATIO_MIN), RATIO_MAX);
}

function baseRatio(codec: string | null, density: number | null): number | null {
  if (!codec || density === null) return null;
  const fit = SOURCE_FIT[codec.toLowerCase()];
  if (!fit) return null;
  const ratio = Math.exp(fit.a + fit.b * Math.log(density));
  return Math.min(Math.max(ratio, RATIO_MIN), RATIO_MAX);
}

/** Size at `setting` relative to the profile's curve: linear in ln(size) between the measured
 * points, and on the nearest segment's slope beyond the ends. */
function curveAt(curve: [number, number][], setting: number): number {
  let i = 0;
  while (i < curve.length - 2 && setting > curve[i + 1]![0]) i++;
  const [x0, y0] = curve[i]!;
  const [x1, y1] = curve[i + 1]!;
  const slope = (Math.log(y1) - Math.log(y0)) / (x1 - x0);
  return Math.exp(Math.log(y0) + slope * (setting - x0));
}

function videoRatio(
  codec: string | null,
  density: number | null,
  family: string | undefined,
  setting: number,
  speed: string,
  measured: Measured | null,
): { ratio: number; tier: "estimators" | "density"; lowConfidence: boolean } | null {
  const profile = family ? PROFILES[family] : undefined;
  if (density === null || !profile) return null;
  const fromFit = codec
    ? estimatorRatio(ESTIMATOR_FIT[codec.toLowerCase()], density, measured)
    : null;
  const base = typeof fromFit === "number" ? fromFit : baseRatio(codec, density);
  if (base === null) return null;
  const rel = curveAt(profile.curve, setting) / curveAt(profile.curve, ANCHOR);
  return {
    ratio: base * profile.multiplier * rel * (profile.speed[speed] ?? 1),
    tier: typeof fromFit === "number" ? "estimators" : "density",
    lowConfidence: fromFit === "outside",
  };
}

/** Estimated size in bytes, and whether it is rough (the flat table, not the density model).
 * `tier` says which model made it, and `lowConfidence` that the file's measurements lie outside
 * what the estimators fit saw (so the density model answered). `families` is the encoder family per
 * output codec; until it has loaded the estimate is rough. */
export function estimateVideoSize(
  i: EstimateInput,
  families: EncoderFamilies | undefined,
): { bytes: number; rough: boolean; tier?: "estimators" | "density"; lowConfidence?: boolean } {
  if (!i.size) return { bytes: 0, rough: false };
  const audioBefore = Math.min(i.audioBefore, i.size);
  const videoBytes = i.size - audioBefore;
  const resF = resolutionScaleFactor(i.width, i.height, i.maxShortSide);

  if (families && i.targetCodec === "hevc") {
    let bitrate = i.videoBitrate;
    // Only the container's total is known: the video is what is left after the audio.
    if (!bitrate && i.duration && i.duration > 0) bitrate = (videoBytes * 8) / i.duration;
    const density = sourceDensity(bitrate, i.width, i.height, i.fps);
    const measured =
      i.qpMean != null && i.packetShare != null && i.duration != null
        ? { qp: i.qpMean, packetShare: i.packetShare, duration: i.duration }
        : null;
    const made = videoRatio(
      i.codecName,
      density,
      families[i.targetCodec],
      i.crf,
      i.speed,
      measured,
    );
    if (made !== null) {
      return {
        bytes: Math.round(videoBytes * made.ratio * resF + i.audioAfter),
        rough: false,
        tier: made.tier,
        lowConfidence: made.lowConfidence,
      };
    }
  }

  const srcEff = SRC_EFF[i.codecName?.toLowerCase() ?? "h264"] ?? 1.0;
  const tgtEff = TGT_EFF[i.targetCodec] ?? 1.0;
  const crfDelta = i.crf - (DEFAULT_CRF[i.targetCodec] ?? 23);
  // QSV and VAAPI have no speed presets (the page hides the choice), so a leftover one must not count.
  const hasPresets = !["qsv", "vaapi"].includes(families?.[i.targetCodec] ?? "");
  const speedF = hasPresets ? (SPEED_FACTOR[i.speed] ?? 1.0) : 1.0;
  const factor = Math.max((tgtEff / srcEff) * Math.pow(2, -crfDelta / 6) * speedF * resF, 0.05);
  return { bytes: Math.round(videoBytes * factor + i.audioAfter), rough: true };
}

const ABOUT_SAME_LOW = 0.85;
const ABOUT_SAME_HIGH = 1.15;

export function estimateLabel(
  bytes: number,
  size: number,
): { text: string; tone: "same" | "shrink" | "grow" | "none" } {
  if (size <= 0) return { text: "—", tone: "none" };
  const ratio = bytes / size;
  if (ratio >= ABOUT_SAME_LOW && ratio <= ABOUT_SAME_HIGH) {
    return { text: "About the same", tone: "same" };
  }
  const pct = Math.round(Math.abs(1 - ratio) * 100);
  return ratio > 1 ? { text: `+${pct}%`, tone: "grow" } : { text: `-${pct}%`, tone: "shrink" };
}
