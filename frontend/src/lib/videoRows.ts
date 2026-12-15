import type { SortDir } from "@/components/FileSelectGrid";
import type { VideoFile } from "@/types/file";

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

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot < 1 ? "" : name.slice(dot + 1).toLowerCase();
}

function valueOf(item: VideoFile, key: VideoSortKey): string | number | null {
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
      return item.created_at;
    case "file_mtime":
      return item.file_mtime;
  }
}

/** Sorted copy. A file with no value for the key goes last in either direction. */
export function sortVideoFiles(items: VideoFile[], key: VideoSortKey, dir: SortDir): VideoFile[] {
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

export function searchVideoFiles(items: VideoFile[], search: string): VideoFile[] {
  const needle = search.trim().toLowerCase();
  return needle ? items.filter((i) => i.filename.toLowerCase().includes(needle)) : items;
}
