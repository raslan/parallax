import type { SortDir } from "@/components/FileSelectGrid";
import type { CatalogueRow } from "@/types/catalogue";

/** A catalogue video row as the file grid, the list and the player read it. */
export interface VideoItem {
  id: number;
  library_id: number;
  filename: string;
  /** The library root and the row's relative path, joined. */
  path: string;
  rel_path: string;
  size: number;
  duration: number | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  codec_name: string | null;
  video_bitrate: number | null;
  /** Changes when the file does, so a replaced file gets a fresh thumbnail. */
  scanned_at: string | null;
  file_date: number | null;
  file_mtime: number | null;
  added_at: string | null;
}

export type VideoSortKey =
  | "filename"
  | "extension"
  | "size"
  | "duration"
  | "video_bitrate"
  | "file_date"
  | "created_at"
  | "file_mtime";

export const VIDEO_SORT_OPTIONS: { value: VideoSortKey; label: string }[] = [
  { value: "filename", label: "Name" },
  { value: "extension", label: "Extension" },
  { value: "size", label: "Size" },
  { value: "duration", label: "Duration" },
  { value: "video_bitrate", label: "Bitrate" },
  { value: "file_date", label: "Content date" },
  { value: "created_at", label: "Added to library" },
  { value: "file_mtime", label: "Date modified" },
];

export function toVideoItem(row: CatalogueRow, root: string): VideoItem {
  return {
    id: row.id,
    library_id: row.library_id,
    filename: row.name,
    path: `${root.replace(/\/+$/, "")}/${row.disk_rel_path ?? row.rel_path}`,
    rel_path: row.rel_path,
    size: row.size ?? 0,
    duration: row.duration ?? null,
    width: row.width ?? null,
    height: row.height ?? null,
    fps: row.fps ?? null,
    codec_name: row.codec ?? null,
    video_bitrate: row.bitrate ?? null,
    scanned_at: row.mtime == null ? null : String(row.mtime),
    file_date: row.taken_at ?? null,
    file_mtime: row.mtime ?? null,
    added_at: row.added_at ?? null,
  };
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot < 1 ? "" : name.slice(dot + 1).toLowerCase();
}

function valueOf(item: VideoItem, key: VideoSortKey): string | number | null {
  switch (key) {
    case "filename":
      return item.filename;
    case "extension":
      return extensionOf(item.filename);
    case "size":
      return item.size;
    case "duration":
      return item.duration;
    case "video_bitrate":
      return item.video_bitrate;
    case "file_date":
      return item.file_date;
    case "created_at":
      return item.added_at;
    case "file_mtime":
      return item.file_mtime;
  }
}

/** Sorted copy. A file with no value for the key goes last in either direction. */
export function sortVideoItems(items: VideoItem[], key: VideoSortKey, dir: SortDir): VideoItem[] {
  const sign = dir === "asc" ? 1 : -1;
  return [...items].sort((a, b) => {
    const x = valueOf(a, key);
    const y = valueOf(b, key);
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    const order =
      typeof x === "number" && typeof y === "number"
        ? x - y
        : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: "base" });
    return order === 0 ? a.id - b.id : sign * order;
  });
}

export function searchVideoItems(items: VideoItem[], search: string): VideoItem[] {
  const needle = search.trim().toLowerCase();
  return needle ? items.filter((i) => i.filename.toLowerCase().includes(needle)) : items;
}
