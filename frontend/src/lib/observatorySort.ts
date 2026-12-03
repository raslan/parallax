import type { ObsSort, ObsSortDir } from "@/types/observatory";

/** The sort keys of Library and Audio: the same ones Parallax's file pages offer. */
export const SORT_OPTIONS: { value: ObsSort; label: string }[] = [
  { value: "name", label: "Name" },
  { value: "extension", label: "Extension" },
  { value: "size", label: "Size" },
  { value: "duration", label: "Duration" },
  { value: "bitrate", label: "Bitrate" },
  { value: "date", label: "Content date" },
  { value: "added", label: "Added to library" },
  { value: "modified", label: "Date modified" },
];

/** The key a page opens on with nothing saved: the newest additions first. */
export const DEFAULT_SORT: ObsSort = "added";

/** The direction a key starts in (the backend's own default, written out so the arrow shows it). */
export function defaultSortDir(sort: ObsSort): ObsSortDir {
  return sort === "name" || sort === "extension" ? "asc" : "desc";
}
