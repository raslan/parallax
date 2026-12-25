import type { SortDir } from "@/components/FileSelectGrid";
import type { CatalogueKind } from "@/types/catalogue";

/** What every page that lists files can sort by. A page may add keys of its own after these. */
export type FileSort =
  | "name"
  | "extension"
  | "size"
  | "duration"
  | "resolution"
  | "codec"
  | "bitrate"
  | "fps"
  | "date"
  | "added"
  | "modified";

export type SortOption<K extends string = FileSort> = { value: K; label: string };

export const FILE_SORTS: SortOption[] = [
  { value: "name", label: "Name" },
  { value: "extension", label: "Extension" },
  { value: "size", label: "Size" },
  { value: "duration", label: "Duration" },
  { value: "resolution", label: "Resolution" },
  { value: "codec", label: "Codec" },
  { value: "bitrate", label: "Bitrate" },
  { value: "fps", label: "Framerate" },
  { value: "date", label: "Content date" },
  { value: "added", label: "Added to library" },
  { value: "modified", label: "Date modified" },
];

const LACKS: Record<CatalogueKind, ReadonlySet<FileSort>> = {
  video: new Set(),
  audio: new Set(["resolution", "fps"]),
  image: new Set(["duration", "codec", "bitrate", "fps"]),
};

/** The shared sorts one kind of file has values for, in the shared order. */
const sortsFor = (kind: CatalogueKind): SortOption[] =>
  FILE_SORTS.filter((o) => !LACKS[kind].has(o.value));

export const VIDEO_SORTS = sortsFor("video");
export const AUDIO_SORTS = sortsFor("audio");
export const IMAGE_SORTS = sortsFor("image");

const A_TO_Z = new Set(["name", "extension", "codec"]);

/** Text starts A to Z; everything else starts largest, longest or newest first. */
export const defaultSortDir = (key: string): SortDir => (A_TO_Z.has(key) ? "asc" : "desc");

/** Pixel count, or null when either side is unknown. */
export const pixelCount = (width: number | null, height: number | null): number | null =>
  width && height ? width * height : null;
