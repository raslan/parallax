/** A file found by name: its id, and its place among the matches when it was found. */
export type Found = { id: number; at: number };

/** The match after (1) or before (-1) the last one found, round the ends; null with no match. */
export function stepFound(matches: number[], last: Found | null, by: 1 | -1): Found | null {
  const now = last ? matches.indexOf(last.id) : -1;
  // A found file that left the list has given its place to the match after it.
  const from = now >= 0 ? now : (last?.at ?? 0) - (by === 1 ? 1 : 0);
  const at = (from + by + matches.length) % matches.length;
  const id = matches[at];
  return id === undefined ? null : { id, at };
}
