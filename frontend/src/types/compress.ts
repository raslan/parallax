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

/** Which files "combine audio tracks" applies to. A file with one track is in neither list. */
export interface CombinePreview {
  combine_ids: number[];
  /** Two or more tracks, in different languages: they keep them. */
  skipped_ids: number[];
}

/** The encoder family ("nvenc", "qsv", "vaapi", "amf", "software") each output codec resolves to. */
export type EncoderFamilies = Record<string, string>;
