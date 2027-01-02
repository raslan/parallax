import type { SortDir } from "@/components/FileSelectGrid";
import { sortByValue } from "@/lib/fileRows";
import { defaultSortDir, type FileSort } from "@/lib/fileSort";
import { videoSortValue } from "@/lib/videoRows";
import type { VideoFile } from "@/types/file";

const DATES: ReadonlySet<FileSort> = new Set(["date", "added", "modified"]);

/** As on the library pages, but dates start oldest first: a merge plays in the order things happened. */
export const firstSortDir = (key: FileSort): SortDir =>
  DATES.has(key) ? "asc" : defaultSortDir(key);

export function sortOrder(
  ids: number[],
  byId: Map<number, VideoFile>,
  key: FileSort,
  dir: SortDir,
): number[] {
  const files = ids.map((id) => byId.get(id)).filter((f): f is VideoFile => !!f);
  return [
    ...sortByValue(files, (f) => videoSortValue(f, key), dir).map((f) => f.id),
    ...ids.filter((id) => !byId.has(id)),
  ];
}

export function syncOrder(
  prev: number[],
  selected: Set<number>,
  byId: Map<number, VideoFile>,
): number[] {
  const kept = prev.filter((id) => selected.has(id));
  const known = new Set(kept);
  const added = sortOrder(
    [...selected].filter((id) => !known.has(id)),
    byId,
    "name",
    "asc",
  );
  return [...kept, ...added];
}

export function defaultOutputName(files: VideoFile[]): string {
  const stems = files.map((f) => f.filename.replace(/\.[^.]+$/, ""));
  if (stems.length === 0) return "";
  let prefix = stems[0]!;
  for (const s of stems.slice(1)) {
    let i = 0;
    while (i < prefix.length && i < s.length && prefix[i] === s[i]) i++;
    prefix = prefix.slice(0, i);
  }
  const cleaned = prefix
    .replace(/[\s\-_.–—([]+$/, "")
    .replace(/\s*\d+$/, "")
    .replace(/[\s\-_.–—([]+$/, "");
  return cleaned.length >= 3 ? cleaned : `${stems[0]} (merged)`;
}

/** Where a file goes: to where another is, to a place counted from 1, or up or down by one. */
export type MoveTo = { file: number } | { place: number } | { by: 1 | -1 };

/** Moves by id: `ids` may hold files the list cannot show yet, which take no place in it. */
export function moveFile(
  ids: number[],
  byId: Map<number, VideoFile>,
  id: number,
  to: MoveTo,
): number[] {
  const shown = ids.filter((i) => byId.has(i));
  const target =
    "file" in to ? to.file : shown["place" in to ? to.place - 1 : shown.indexOf(id) + to.by];
  const at = target === undefined ? -1 : ids.indexOf(target);
  if (at < 0 || !ids.includes(id)) return ids;
  const next = ids.filter((i) => i !== id);
  next.splice(at, 0, id);
  return next;
}
