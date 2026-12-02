export interface CompressCodec {
  id: string;
  label: string;
  encoder: string;
  default_crf: number;
  crf_min: number;
  crf_max: number;
  description: string;
}

export interface ResolutionPreset {
  id: string;
  label: string;
  max_short_side: number | null;
}

export interface CompressAudioOptions {
  modes: string[];
  qualities: { id: string; kbps: number }[];
  /** Codecs a browser plays: Auto copies these tracks and re-encodes the rest. */
  web_safe_codecs: string[];
}

interface EstimatorProfile {
  anchor_q: number;
  multiplier: number;
  offset: number;
  curve: [number, number][];
}

/** The constants behind the size estimate (`compress_estimator.json`). */
export interface EstimatorConstants {
  source: Record<string, { a: number; b: number }>;
  ratio_min: number;
  ratio_max: number;
  profiles: Record<string, EstimatorProfile>;
  speed: Record<string, Record<string, number>>;
  about_same_low: number;
  about_same_high: number;
}

export interface EstimatorParams {
  constants: EstimatorConstants;
  /** The encoder family each output codec resolves to ("nvenc", "qsv", "vaapi", "amf", "software"). */
  families: Record<string, string>;
}
