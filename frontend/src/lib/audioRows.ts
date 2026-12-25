import type { FileSort } from "@/lib/fileSort";
import { extensionOf } from "@/lib/path";
import type { AudioFile } from "@/types/audio";

export function audioSortValue(file: AudioFile, key: FileSort): string | number | null {
  switch (key) {
    case "name":
      return file.filename;
    case "extension":
      return extensionOf(file.filename);
    case "size":
      return file.size;
    case "duration":
      return file.duration;
    case "codec":
      return file.codec_name;
    case "bitrate":
      return file.bitrate;
    case "date":
      return file.file_date;
    case "added":
      return file.created_at;
    case "modified":
      return file.file_mtime;
    default:
      return null;
  }
}
