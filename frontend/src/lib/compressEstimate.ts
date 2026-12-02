import type { EstimatorConstants, EstimatorParams } from "@/types/compress";

// The size estimate for video Compress. Mirrors `estimate_size_detail` and `compress_estimator.py`
// in the backend: keep the arithmetic identical (`compress_estimate_cases.json` pins both).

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

const MAX_NATIVE_Q = 51;

export type EstimateInput = {
  size: number;
  codecName: string | null;
  videoBitrate: number | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  duration: number | null;
  targetCodec: string;
  /** The quality setting as the page shows it (the NVENC-equivalent number). */
  crf: number;
  speed: string;
  /** Short-side cap in pixels, or null for the original size. */
  maxShortSide: number | null;
  /** Bytes the audio takes now and after the audio pick (`estimateAudioBytes`). */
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

function baseRatio(c: EstimatorConstants, codec: string | null, density: number | null) {
  if (!codec || density === null || density <= 0) return null;
  const fit = c.source[codec.toLowerCase()];
  if (!fit) return null;
  const ratio = Math.exp(fit.a + fit.b * Math.log(density));
  return Math.min(Math.max(ratio, c.ratio_min), c.ratio_max);
}

function curveRelative(c: EstimatorConstants, family: string, nativeQ: number): number {
  const pts = c.profiles[family]!.curve;
  let lo = pts[0]!;
  let hi = pts[1]!;
  if (nativeQ >= pts[pts.length - 1]![0]) {
    lo = pts[pts.length - 2]!;
    hi = pts[pts.length - 1]!;
  } else if (nativeQ > pts[0]![0]) {
    for (let i = 0; i < pts.length - 1; i++) {
      if (pts[i]![0] <= nativeQ && nativeQ <= pts[i + 1]![0]) {
        lo = pts[i]!;
        hi = pts[i + 1]!;
        break;
      }
    }
  }
  const slope = (Math.log(hi[1]) - Math.log(lo[1])) / (hi[0] - lo[0]);
  return Math.exp(Math.log(lo[1]) + slope * (nativeQ - lo[0]));
}

/** The video part's size ratio, or null when the model cannot be used. */
function videoRatio(
  c: EstimatorConstants,
  codec: string | null,
  density: number | null,
  family: string | undefined,
  setting: number,
  speed: string,
): number | null {
  const base = baseRatio(c, codec, density);
  const profile = family ? c.profiles[family] : undefined;
  if (base === null || !family || !profile) return null;
  const native = Math.min(Math.max(Math.round(setting + profile.offset), 0), MAX_NATIVE_Q);
  const rel = curveRelative(c, family, native) / curveRelative(c, family, profile.anchor_q);
  return base * profile.multiplier * rel * (c.speed[family]?.[speed] ?? 1);
}

/** Estimated size in bytes, and whether it is rough (the flat table, not the density model). */
export function estimateVideoSize(
  i: EstimateInput,
  params: EstimatorParams | undefined,
): { bytes: number; rough: boolean } {
  if (!i.size) return { bytes: 0, rough: false };
  const audioBefore = Math.min(i.audioBefore, i.size);
  const videoBytes = i.size - audioBefore;
  const resF = resolutionScaleFactor(i.width, i.height, i.maxShortSide);

  if (params && i.targetCodec === "hevc") {
    let bitrate = i.videoBitrate;
    // Only the container's total is known: the video is what is left after the audio.
    if (!bitrate && i.duration && i.duration > 0) bitrate = (videoBytes * 8) / i.duration;
    const density = sourceDensity(bitrate, i.width, i.height, i.fps);
    const ratio = videoRatio(
      params.constants,
      i.codecName,
      density,
      params.families[i.targetCodec],
      i.crf,
      i.speed,
    );
    if (ratio !== null) {
      return { bytes: Math.round(videoBytes * ratio * resF + i.audioAfter), rough: false };
    }
  }

  const srcEff = SRC_EFF[i.codecName?.toLowerCase() ?? "h264"] ?? 1.0;
  const tgtEff = TGT_EFF[i.targetCodec] ?? 1.0;
  const crfDelta = i.crf - (DEFAULT_CRF[i.targetCodec] ?? 23);
  const speedF = SPEED_FACTOR[i.speed] ?? 1.0;
  const factor = Math.max((tgtEff / srcEff) * Math.pow(2, -crfDelta / 6) * speedF * resF, 0.05);
  return { bytes: Math.round(videoBytes * factor + i.audioAfter), rough: true };
}

const ABOUT_SAME_LOW = 0.85;
const ABOUT_SAME_HIGH = 1.15;

/** How the page words an estimate: "about the same" inside the band, otherwise the change. */
export function estimateLabel(
  bytes: number,
  size: number,
  params: EstimatorParams | undefined,
): { text: string; tone: "same" | "shrink" | "grow" | "none" } {
  if (size <= 0) return { text: "—", tone: "none" };
  const low = params?.constants.about_same_low ?? ABOUT_SAME_LOW;
  const high = params?.constants.about_same_high ?? ABOUT_SAME_HIGH;
  const ratio = bytes / size;
  if (ratio >= low && ratio <= high) return { text: "about the same", tone: "same" };
  const pct = Math.round(Math.abs(1 - ratio) * 100);
  return ratio > 1 ? { text: `+${pct}%`, tone: "grow" } : { text: `-${pct}%`, tone: "shrink" };
}
