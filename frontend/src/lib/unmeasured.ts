import type { Scope } from "@/lib/libraryScope";
import type { CatalogueRow, Measurement } from "@/types/catalogue";

/** Where a scoped job looks, as the end of "... in <this>". */
export function scopeLabel(scope: Scope, folder: string): string {
  if (scope === "all") return "this library";
  if (scope === "recurse") return folder ? "this folder and the folders below it" : "this library";
  return "this folder";
}

/** Rows that support a measurement and lack it. A kind without the measurement is never counted. */
export function countUnmeasured(rows: CatalogueRow[], measurement: Measurement): number {
  let n = 0;
  for (const row of rows) if (row.missing.includes(measurement)) n += 1;
  return n;
}
