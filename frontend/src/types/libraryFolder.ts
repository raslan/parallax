import type { CatalogueKind } from "@/types/catalogue";

/** How many files of each kind a folder holds, as the scanners would index them. */
export type MediaCounts = Record<CatalogueKind, number>;

export interface LibraryFolder {
  id: number;
  name: string;
  path: string;
  /** The libraries this folder holds, one per ticked kind. */
  libraries: { kind: CatalogueKind; id: number }[];
  /** On a removed folder: the types it was a library of, which Restore brings back. */
  removed_kinds: CatalogueKind[];
  obs_media_start: string | null;
  obs_audio_start: string | null;
}

/** What merging one folder into another would do. */
export interface MergePreview {
  files: number;
  renamed: number;
  /** The files have to be copied between drives, so the merge runs as a job. */
  copies: boolean;
}

/** Originals kept on disk for one type of a folder. */
export interface KindLeftovers {
  kind: CatalogueKind;
  dir_name: string;
  count: number;
  total_bytes: number;
}
