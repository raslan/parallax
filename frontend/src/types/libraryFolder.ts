import type { CatalogueKind } from "@/types/catalogue";

/** How many files of each kind a folder holds, as the scanners would index them. */
export type MediaCounts = Record<CatalogueKind, number>;

export interface LibraryFolder {
  id: number;
  name: string;
  path: string;
  /** The libraries this folder holds, one per ticked kind. */
  libraries: { kind: CatalogueKind; id: number }[];
  obs_media_start: string | null;
  obs_audio_start: string | null;
}
