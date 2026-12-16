import type { SortDir } from "@/components/FileSelectGrid";
import { sortByValue } from "@/lib/fileRows";
import type { ImageFile } from "@/types/image";

export type ImageSortKey =
  | "filename"
  | "size"
  | "exif_date"
  | "created_at"
  | "file_mtime"
  | "width";

export const IMAGE_SORT_OPTIONS: { value: ImageSortKey; label: string }[] = [
  { value: "filename", label: "Name" },
  { value: "size", label: "Size" },
  { value: "exif_date", label: "Content date" },
  { value: "created_at", label: "Added to library" },
  { value: "file_mtime", label: "Date modified" },
  { value: "width", label: "Width" },
];

export function sortImageFiles(items: ImageFile[], key: ImageSortKey, dir: SortDir): ImageFile[] {
  return sortByValue(items, (item) => item[key], dir);
}
