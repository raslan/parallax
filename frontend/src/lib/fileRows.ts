import type { SortDir } from "@/components/FileSelectGrid";

/** Sorted copy. A file with no value goes last in either direction. */
export function sortByValue<T extends { id: number }>(
  items: T[],
  valueOf: (item: T) => string | number | null,
  dir: SortDir,
): T[] {
  const sign = dir === "asc" ? 1 : -1;
  return [...items].sort((a, b) => {
    const x = valueOf(a);
    const y = valueOf(b);
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    const order =
      typeof x === "number" && typeof y === "number"
        ? x - y
        : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: "base" });
    return order === 0 ? a.id - b.id : sign * order;
  });
}

// NFC on both sides: names written by macOS are decomposed, what a keyboard types is not.
const folded = (text: string) => text.normalize("NFC").toLowerCase();

/** The "Filter by name…" box's matching. A blank search returns `items` itself. */
export function searchNames<T>(items: T[], search: string, nameOf: (item: T) => string): T[] {
  const needle = folded(search.trim());
  return needle ? items.filter((i) => folded(nameOf(i)).includes(needle)) : items;
}

export function searchByName<T extends { filename: string }>(items: T[], search: string): T[] {
  return searchNames(items, search, (i) => i.filename);
}
