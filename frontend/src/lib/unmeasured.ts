import type { CatalogueRow, Measurement } from "@/types/catalogue";

/** Rows that support a measurement and lack it. A kind without the measurement is never counted. */
export function countUnmeasured(rows: CatalogueRow[], measurement: Measurement): number {
  let n = 0;
  for (const row of rows) if (row.missing.includes(measurement)) n += 1;
  return n;
}
