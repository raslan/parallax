import type { ShowMoveResult, SourceRenumberPreview } from "@/types/shows";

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

/** What renumbering a source's season does, from the server's preview, one fact per line. */
export function renumberLines(r: SourceRenumberPreview): string[] {
  const from = `Season ${r.season}`;
  const to = `Season ${r.to}`;
  const lines = [
    r.renamed > 0
      ? `${plural(r.renamed, "video", "videos")} in ${from} will be renamed to ${to}; the files on disk are renamed too.`
      : `${from} becomes ${to}. No videos are filed in it, so no files are renamed.`,
  ];
  if (r.held > 0) {
    lines.push(
      r.held === 1
        ? `1 held video keeps its file and takes ${to} when approved.`
        : `${r.held} held videos keep their files and take ${to} when approved.`,
    );
  }
  if (r.records > 0) {
    lines.push(
      r.records === 1
        ? "1 other record is renumbered too; it has no files."
        : `${r.records} other records are renumbered too; they have no files.`,
    );
  }
  return lines;
}

export const renumberSummary = (r: SourceRenumberPreview) => renumberLines(r).join(" ");

export function cutSummary(r: ShowMoveResult, title: string | null) {
  return [
    `Move ${title || "this video"} and the ${plural(r.moved - 1, "episode", "episodes")} after it to a new season, in the same order.`,
    ...gapNotes(r),
  ].join(" ");
}
