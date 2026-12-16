export type OriginalsMedia = "video" | "audio" | "image";

export interface Original {
  /** Null for a file in `_originals/` that has no record. */
  id: number | null;
  path: string;
  original_path: string | null;
  filename: string;
  library_id: number;
  library_name: string;
  original_size: number;
  /** A job wrote a file in its place, rather than it being removed. */
  replaced: boolean;
  current_path: string | null;
  current_size: number | null;
  savings_bytes: number | null;
  missing: boolean;
  /** A Live Photo, whose clip is kept and restored with it. */
  live: boolean;
}

export interface OriginalsSummary {
  entries: Original[];
  total_original_bytes: number;
  total_current_bytes: number;
  total_savings_bytes: number;
}

export interface NameTaken {
  name: string;
  suggestion: string;
}

export interface RestoreBatchResult {
  restored: number;
  failed: { id: number; name: string; error: string }[];
  taken: ({ id: number } & NameTaken)[];
}
