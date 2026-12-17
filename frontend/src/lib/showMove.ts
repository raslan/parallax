import type { ShowEpisode } from "@/types/shows";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const carried = (e: ShowEpisode) =>
  e.season != null &&
  e.episode != null &&
  (e.state === "filed" ||
    e.state === "missing" ||
    e.state === "deleted" ||
    e.state === "held" ||
    e.state === "failed");

/** What each season the videos leave does to close the gap they open. */
function gapNotes(rows: ShowEpisode[], all: ShowEpisode[]): string[] {
  const ids = new Set(rows.map((e) => e.id));
  const seasons = [...new Set(rows.map((e) => e.season))]
    .filter((s): s is number => s != null)
    .sort((a, b) => a - b);
  return seasons.map((season) => {
    const first = Math.min(...rows.filter((e) => e.season === season).map((e) => e.episode ?? 0));
    const left = all.filter((e) => e.season === season && !ids.has(e.id) && carried(e));
    const shifted = left.map((e) => e.episode ?? 0).filter((n) => n > first);
    if (left.length === 0) return `Season ${season} is left empty and is removed.`;
    if (shifted.length === 0) return `Season ${season} keeps its numbers.`;
    return `Season ${season} renumbers E${Math.min(...shifted)}..E${Math.max(...shifted)} to close the gap.`;
  });
}

/** The confirm text for moving these filed videos to a season, or to a new one when null. */
export function moveSummary(rows: ShowEpisode[], all: ShowEpisode[], target: number | null) {
  const where = target == null ? "to a new season" : `to Season ${target}, after its last episode`;
  const only = rows.length === 1 ? ["Only this episode moves."] : [];
  return [
    `Move ${plural(rows.length, "episode", "episodes")} ${where}.`,
    ...only,
    ...gapNotes(rows, all),
  ].join(" ");
}

/** The episodes a cut at this one moves: itself and every later one in its season. */
function cutRows(e: ShowEpisode, all: ShowEpisode[]) {
  return [
    e,
    ...all.filter(
      (o) => o.season === e.season && carried(o) && (o.episode ?? 0) > (e.episode ?? 0),
    ),
  ];
}

export function cutSummary(e: ShowEpisode, all: ShowEpisode[]) {
  const rows = cutRows(e, all);
  return [
    `Move ${e.title || "this video"} and the ${plural(rows.length - 1, "episode", "episodes")} after it to a new season, in the same order.`,
    ...gapNotes(rows, all),
  ].join(" ");
}
