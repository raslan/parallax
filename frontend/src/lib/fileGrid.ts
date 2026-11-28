import type { SortDir } from "@/components/FileSelectGrid";

export function applySortDir<T>(arr: T[], dir: SortDir): T[] {
  return dir === "desc" ? [...arr].reverse() : arr;
}

export function filterByFilename<T extends { filename: string }>(files: T[], search: string): T[] {
  const q = search.trim().toLowerCase();
  return q ? files.filter((f) => f.filename.toLowerCase().includes(q)) : files;
}
