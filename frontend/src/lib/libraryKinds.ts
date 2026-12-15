import type { CatalogueKind } from "@/types/catalogue";
import type { MediaCounts } from "@/types/libraryFolder";

export const MEDIA_KINDS: { kind: CatalogueKind; label: string }[] = [
  { kind: "video", label: "Videos" },
  { kind: "image", label: "Images" },
  { kind: "audio", label: "Audio" },
];

/**
 * The types an add-folder form currently has ticked: the owner's own choice where there is one,
 * otherwise every type the folder holds files of. Before the count arrives nothing is ticked.
 */
export function kindsToAdd(
  counts: MediaCounts | undefined,
  ticks: Partial<Record<CatalogueKind, boolean>>,
): CatalogueKind[] {
  return MEDIA_KINDS.map((k) => k.kind).filter((kind) => ticks[kind] ?? (counts?.[kind] ?? 0) > 0);
}
