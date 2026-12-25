import type { AudioTrack } from "@/types/file";

export type CatalogueKind = "video" | "image" | "audio";

export type Measurement =
  | "byte_hash"
  | "phash"
  | "phash_frames"
  | "detections"
  | "fingerprint"
  | "thumbnails";

/** One slim row per file. The server omits null fields, so every optional field may be absent. */
export interface CatalogueRow {
  id: number;
  kind: CatalogueKind;
  library_id: number;
  /** Relative to the library root, NFC, "/" separated. */
  rel_path: string;
  /** The path as the disk spells it, sent only where that differs from the NFC `rel_path`. */
  disk_rel_path?: string;
  name: string;
  size?: number;
  mtime?: number;
  added_at?: string;
  taken_at?: number;
  width?: number;
  height?: number;
  duration?: number;
  orientation?: number;
  /** Paired Live Photo clip, relative to the library root. */
  live_clip?: string;
  codec?: string;
  /** Bits per second: the video stream's on video rows, the file's on audio rows. */
  bitrate?: number;
  /** Frames per second (video rows only). */
  fps?: number;
  /** Video rows: how many audio tracks, their languages ("" for none named) and codecs. */
  audio_count?: number;
  audio_langs?: string[];
  audio_codecs?: string[];
  /** Video rows: the languages of the subtitles inside the file. */
  sub_langs?: string[];
  /** The file's on audio rows, the widest audio track's on video rows. */
  channels?: number;
  /** Hz (audio rows only). */
  sample_rate?: number;
  /** Video and image rows: the scan state and whether the probe or scan has run. */
  status?: string;
  scanned?: boolean;
  /** Image rows: the last scan of this file failed, and the camera that took it. */
  scan_error?: boolean;
  camera?: string;
  has_thumbnail: boolean;
  /** Measurements this file has. */
  has: Measurement[];
  /** Measurements this kind supports that this file lacks. A kind's other measurements are in neither. */
  missing: Measurement[];
}

/** Per-file values too big for the slim row, asked for by name. A file without a value leaves it out. */
export interface CatalogueHeavy {
  id: number;
  audio_tracks?: AudioTrack[];
  phash?: string;
  phash_frames?: string;
  byte_hash?: string;
  shared_audio?: string;
  detections?: { label: string; confidence: number }[];
}

export type HeavyField = Exclude<keyof CatalogueHeavy, "id">;
