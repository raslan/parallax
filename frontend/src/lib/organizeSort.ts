import type { SortDir } from "@/components/FileSelectGrid";
import {
  defaultSortDir,
  FILE_SORTS,
  pixelCount,
  type FileSort,
  type SortOption,
} from "@/lib/fileSort";
import { naturalCompare } from "@/lib/naturalSort";
import { extensionOf } from "@/lib/path";
import type { FileDetails, FolderNodeInfo, OrganizeFile, OrganizeTagInfo } from "@/types/organize";

export type FolderSortKey = "files" | "size" | "name";

type TagSortKey =
  | "tag_title"
  | "tag_description"
  | "tag_artist"
  | "tag_album"
  | "tag_genre"
  | "tag_date";

/** Files here are in no library, so "Added to library" is the one shared sort they lack. */
type SharedSort = Exclude<FileSort, "added">;

export type FileSortKey = SharedSort | "kind" | TagSortKey;

export const FOLDER_SORT_OPTIONS: { value: FolderSortKey; label: string }[] = [
  { value: "name", label: "Name" },
  { value: "size", label: "Size" },
  { value: "files", label: "Files" },
];

const isShared = (o: SortOption): o is SortOption<SharedSort> => o.value !== "added";

export const FILE_SORT_OPTIONS: { value: FileSortKey; label: string }[] = [
  ...FILE_SORTS.filter(isShared),
  { value: "kind", label: "Type" },
  { value: "tag_title", label: "Tag: Title" },
  { value: "tag_description", label: "Tag: Description" },
  { value: "tag_artist", label: "Tag: Artist" },
  { value: "tag_album", label: "Tag: Album" },
  { value: "tag_genre", label: "Tag: Genre" },
  { value: "tag_date", label: "Tag: Date" },
];

/** Names read A→Z first; counts and sizes largest first (`useSort`'s `defaultDir`). */
export const folderSortDefaultDir = (key: FolderSortKey): SortDir =>
  key === "name" ? "asc" : "desc";

/** The shared directions; Type and the tags are text, so they read A to Z too. */
export const fileSortDefaultDir = (key: FileSortKey): SortDir =>
  key === "kind" || key.startsWith("tag_") ? "asc" : defaultSortDir(key);

/**
 * Sorts a copy of `folders`. Names use the locale-aware natural compare (so
 * "Season 2" < "Season 10" and Hangul/Latin mix without throwing). Ties keep
 * their input order in both directions (Array.sort is stable; the direction is
 * applied to the comparator, never by reversing the result).
 */
export function sortFolders(
  folders: FolderNodeInfo[],
  key: FolderSortKey,
  dir: SortDir,
): FolderNodeInfo[] {
  const sign = dir === "asc" ? 1 : -1;
  const cmp = (a: FolderNodeInfo, b: FolderNodeInfo) => {
    if (key === "files") return a.total.files - b.total.files;
    if (key === "size") return a.total.bytes - b.total.bytes;
    return naturalCompare(a.name, b.name);
  };
  return [...folders].sort((a, b) => sign * cmp(a, b));
}

const KIND_ORDER: Record<OrganizeFile["kind"], number> = { video: 0, image: 1, audio: 2, other: 3 };

/** The value a details-backed key sorts on, or null when the file has none (yet). */
function detailValue(
  d: FileDetails | null | undefined,
  key: FileSortKey,
  mtime: number,
): number | string | null {
  if (!d) return null;
  switch (key) {
    case "duration":
      return d.duration;
    case "resolution":
      return pixelCount(d.width, d.height);
    case "codec":
      return d.codec;
    case "bitrate":
      return d.bitrate;
    case "fps":
      return d.fps ?? null;
    case "date":
      return d.date ?? mtime;
    default:
      return null;
  }
}

const DETAIL_KEYS = new Set<FileSortKey>([
  "duration",
  "resolution",
  "codec",
  "bitrate",
  "fps",
  "date",
]);

/** A tag key's value for a file, or null when its tags haven't loaded or lack that tag. */
function tagSortValue(t: OrganizeTagInfo | null | undefined, key: FileSortKey): string | null {
  return t?.fields[key.slice("tag_".length)] ?? null;
}

/**
 * Sorts a copy of `files` by `key`. Name/codec use the natural compare,
 * resolution the pixel count. For the details-backed keys (`DETAIL_KEYS`) and the
 * tag keys, files without that value — details or tags not
 * loaded, failed, or the field is empty — go last in input order, whatever the
 * direction. Ties keep their input order in both directions.
 */
export function sortFiles(
  files: OrganizeFile[],
  details: Record<string, FileDetails | null>,
  key: FileSortKey,
  dir: SortDir,
  tags?: Record<string, OrganizeTagInfo | null>,
): OrganizeFile[] {
  const sign = dir === "asc" ? 1 : -1;
  if (DETAIL_KEYS.has(key) || key.startsWith("tag_")) {
    const known: { f: OrganizeFile; v: number | string }[] = [];
    const missing: OrganizeFile[] = [];
    for (const f of files) {
      const v = key.startsWith("tag_")
        ? tagSortValue(tags?.[f.path], key)
        : detailValue(details[f.path], key, f.mtime);
      if (v == null) missing.push(f);
      else known.push({ f, v });
    }
    known.sort((a, b) => {
      const c =
        typeof a.v === "string" || typeof b.v === "string"
          ? naturalCompare(String(a.v), String(b.v))
          : a.v - b.v;
      return sign * c;
    });
    return [...known.map((k) => k.f), ...missing];
  }
  const cmp = (a: OrganizeFile, b: OrganizeFile) => {
    switch (key) {
      case "size":
        return a.size - b.size;
      case "modified":
        return a.mtime - b.mtime;
      case "extension":
        return naturalCompare(extensionOf(a.name), extensionOf(b.name));
      case "kind":
        return KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
      default:
        return naturalCompare(a.name, b.name);
    }
  };
  return [...files].sort((a, b) => sign * cmp(a, b));
}
