import type { SortDir } from "@/components/FileSelectGrid";
import { sortByValue } from "@/lib/fileRows";
import { extensionOf } from "@/lib/path";
import type { AudioFile } from "@/types/audio";

export type AudioSortKey =
  | "filename"
  | "extension"
  | "size"
  | "duration"
  | "bitrate"
  | "file_date"
  | "created_at"
  | "file_mtime";

export const AUDIO_SORT_OPTIONS: { value: AudioSortKey; label: string }[] = [
  { value: "filename", label: "Name" },
  { value: "extension", label: "Extension" },
  { value: "size", label: "Size" },
  { value: "duration", label: "Duration" },
  { value: "bitrate", label: "Bitrate" },
  { value: "file_date", label: "Content date" },
  { value: "created_at", label: "Added to library" },
  { value: "file_mtime", label: "Date modified" },
];

export function sortAudioFiles(items: AudioFile[], key: AudioSortKey, dir: SortDir): AudioFile[] {
  const valueOf = (f: AudioFile) => (key === "extension" ? extensionOf(f.filename) : f[key]);
  return sortByValue(items, valueOf, dir);
}
