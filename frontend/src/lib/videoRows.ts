import type { SortDir } from "@/components/FileSelectGrid";
import { sortByValue } from "@/lib/fileRows";
import { extensionOf } from "@/lib/path";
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

export function sortVideoFiles(items: VideoFile[], key: VideoSortKey, dir: SortDir): VideoFile[] {
  return sortByValue(items, (item) => valueOf(item, key), dir);
}
