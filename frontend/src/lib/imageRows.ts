import { pixelCount, type FileSort } from "@/lib/fileSort";
import { extensionOf } from "@/lib/path";
import type { ImageFile } from "@/types/image";

export function imageSortValue(file: ImageFile, key: FileSort): string | number | null {
  switch (key) {
    case "name":
      return file.filename;
    case "extension":
      return extensionOf(file.filename);
    case "size":
      return file.size;
    case "resolution":
      return pixelCount(file.width, file.height);
    case "date":
      return file.exif_date ?? file.file_mtime;
    case "added":
      return file.created_at;
    case "modified":
      return file.file_mtime;
    default:
      return null;
  }
}
