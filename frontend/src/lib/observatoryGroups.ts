import type { ObsEntry, ObsFolder } from "@/types/observatory";

export const parentOf = (relPath: string) =>
  relPath.slice(0, Math.max(0, relPath.lastIndexOf("/")));

export type EntryGroup = { relPath: string; entries: ObsEntry[] };

/** Entries grouped under their folder, folders in path order. */
export function groupByFolder(entries: ObsEntry[]): EntryGroup[] {
  const groups = new Map<string, ObsEntry[]>();
  for (const e of entries) {
    const key = parentOf(e.relPath);
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  return [...groups]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([relPath, list]) => ({ relPath, entries: list }));
}

/** The name to show for a folder: its alias, else its own name, else the last path segment. */
export function folderLabel(relPath: string, folders: Map<string, ObsFolder>): string {
  const f = folders.get(relPath);
  if (f) return f.alias ?? f.name;
  return relPath === "" ? "Library" : relPath.slice(relPath.lastIndexOf("/") + 1);
}
