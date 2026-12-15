import type { SortDir } from "@/components/FileSelectGrid";
import type { ImageFile } from "@/types/image";

export type ImageSortKey =
  "filename" | "size" | "exif_date" | "created_at" | "file_mtime" | "width";

export const IMAGE_SORT_OPTIONS: { value: ImageSortKey; label: string }[] = [
  { value: "filename", label: "Name" },
  { value: "size", label: "Size" },
  { value: "exif_date", label: "Content date" },
  { value: "created_at", label: "Added to library" },
  { value: "file_mtime", label: "Date modified" },
  { value: "width", label: "Width" },
];

/** Sorted copy. A file with no value for the key goes last in either direction. */
export function sortImageFiles(items: ImageFile[], key: ImageSortKey, dir: SortDir): ImageFile[] {
  const sign = dir === "asc" ? 1 : -1;
  return [...items].sort((a, b) => {
    const x = a[key];
    const y = b[key];
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    const order =
      typeof x === "number" && typeof y === "number"
        ? x - y
        : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: "base" });
    return order === 0 ? a.id - b.id : sign * order;
  });
}
