export type CatalogueKind = "video" | "image" | "audio";

export type Measurement = "byte_hash" | "phash" | "phash_frames" | "detections" | "fingerprint";

/** One slim row per file. The server omits null fields, so every optional field may be absent. */
export interface CatalogueRow {
  id: number;
  kind: CatalogueKind;
  library_id: number;
  /** Relative to the library root, NFC, "/" separated. */
  rel_path: string;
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
  has_thumbnail: boolean;
  /** Measurements this file has. */
  has: Measurement[];
  /** Measurements this kind supports that this file lacks. A kind's other measurements are in neither. */
  missing: Measurement[];
}
