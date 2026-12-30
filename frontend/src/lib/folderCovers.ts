import { cleanFolder } from "@/lib/libraryScope";
import type { CatalogueRow } from "@/types/catalogue";

/**
 * The file whose picture stands for each subfolder of `folder` (keyed by the subfolder's path):
 * the first by path that has a thumbnail, or the first of all while none has.
 */
export function folderCovers(rows: CatalogueRow[], folder: string): Map<string, CatalogueRow> {
  const base = cleanFolder(folder);
  const prefix = base ? `${base}/` : "";
  const covers = new Map<string, CatalogueRow>();
  for (const row of rows) {
    if (row.kind === "audio" || !row.rel_path.startsWith(prefix)) continue;
    const slash = row.rel_path.indexOf("/", prefix.length);
    if (slash === -1) continue;
    const sub = row.rel_path.slice(0, slash);
    const now = covers.get(sub);
    const better =
      !now ||
      (row.has_thumbnail === now.has_thumbnail ? row.rel_path < now.rel_path : row.has_thumbnail);
    if (better) covers.set(sub, row);
  }
  return covers;
}
