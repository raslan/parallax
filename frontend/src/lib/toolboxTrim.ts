/** What a trim leaves of a file, in seconds. `null` when the file's length is unknown. */
export function trimmedLength(
  duration: number | null,
  start: number,
  end: number,
): number | null | "too-short" {
  if (!duration) return null;
  const left = duration - start - end;
  return left > 0 ? left : "too-short";
}

/** Those of `files` the trim would leave nothing of; `null` when there are none. */
export function tooShortPick(
  files: readonly { id: number; duration: number | null }[],
  start: number,
  end: number,
): { count: number; ids: ReadonlySet<number> } | null {
  const ids = new Set(
    files.filter((f) => trimmedLength(f.duration, start, end) === "too-short").map((f) => f.id),
  );
  return ids.size > 0 ? { count: ids.size, ids } : null;
}
