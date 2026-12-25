import { pixelCount, type FileSort } from "@/lib/fileSort";
import { extensionOf } from "@/lib/path";
import type { VideoFile } from "@/types/file";

export function videoSortValue(file: VideoFile, key: FileSort): string | number | null {
  switch (key) {
    case "name":
      return file.filename;
    case "extension":
      return extensionOf(file.filename);
    case "size":
      return file.size;
    case "duration":
      return file.duration;
    case "resolution":
      return pixelCount(file.file_width, file.file_height);
    case "codec":
      return file.codec_name;
    case "bitrate":
      return file.video_bitrate;
    case "fps":
      return file.file_fps;
    case "date":
      return file.file_date;
    case "added":
      return file.created_at;
    case "modified":
      return file.file_mtime;
  }
}
