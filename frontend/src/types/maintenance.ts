export interface LeftoverFile {
  path: string;
  name: string;
  folder: string;
  size: number;
  /** `partial`: an unfinished download. `piece`: a part that was never merged. */
  kind: "partial" | "piece";
}

export interface LeftoverList {
  items: LeftoverFile[];
  total_bytes: number;
}

export interface LeftoverResult {
  deleted: string[];
  failed: { path: string; error: string }[];
}

export interface OrphanBackup {
  id: number;
  kind: "video" | "audio" | "image";
  name: string;
  original_path: string;
  size: number;
  /** The backup file is not on disk: a drive may only be unplugged. */
  missing: boolean;
}

export interface OrphanBackupList {
  items: OrphanBackup[];
  total_bytes: number;
}

export interface OrphanDeleteResult {
  deleted: number;
  freed_bytes: number;
  refused: number[];
}

export interface DeprecatedItem {
  id: string;
  name: string;
  reason: string;
  path: string;
  size: number;
}

export interface DeprecatedList {
  items: DeprecatedItem[];
  total_bytes: number;
}
