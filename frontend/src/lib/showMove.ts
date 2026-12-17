import type { ShowMoveResult } from "@/types/shows";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What each season the videos leave does, as the server reported it. */
function gapNotes(r: ShowMoveResult): string[] {
  return r.sources.map((season) => {
    if (r.emptied.includes(season)) return `Season ${season} is left empty and is removed.`;
    if (r.shifted.includes(season)) return `Season ${season} renumbers to close the gap.`;
    return `Season ${season} keeps its numbers.`;
  });
}

/** The confirm text for moving videos to a season, or to a new one when `target` is null. */
export function moveSummary(r: ShowMoveResult, target: number | null) {
  const where = target == null ? "to a new season" : `to Season ${target}, after its last episode`;
  const only = r.moved === 1 ? ["Only this episode moves."] : [];
  return [`Move ${plural(r.moved, "episode", "episodes")} ${where}.`, ...only, ...gapNotes(r)].join(
    " ",
  );
}

export function cutSummary(r: ShowMoveResult, title: string | null) {
  return [
    `Move ${title || "this video"} and the ${plural(r.moved - 1, "episode", "episodes")} after it to a new season, in the same order.`,
    ...gapNotes(r),
  ].join(" ");
}
