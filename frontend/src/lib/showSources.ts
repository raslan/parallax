import type { FirstSyncMode, NewSourcePayload, ShowProbe, ShowSource } from "@/types/shows";

export type SeasonsChoice = "playlist" | "uploader" | "year" | "cuts";

export interface SourceChoices {
  url: string;
  probe: ShowProbe;
  /** Picked playlist ids, in the order they were ticked. */
  picked: string[];
  seasons: Record<string, string>;
  outside: boolean;
  seasonsChoice: SeasonsChoice;
  firstSync: FirstSyncMode;
  latestCount: string;
  startVideo: string | null;
  hold: boolean;
  shorts: boolean;
  live: boolean;
  /** Season numbers the show already uses, as the server reports them. */
  usedSeasons: number[];
}

export const seasonOf = (raw: string | undefined, fallback: number) => {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 999 ? n : fallback;
};

export const ruleOfChoice = (choice: SeasonsChoice) => (choice === "playlist" ? "fixed" : choice);

export const choiceOfRule = (rule: ShowSource["season_rule"]): SeasonsChoice =>
  rule === "fixed" ? "playlist" : rule;

/** The sources a filled-in Add source form stands for, in position order. */
export function buildSourcePayloads(c: SourceChoices): NewSourcePayload[] {
  if (c.probe.kind === "video") {
    return [
      {
        url: c.url,
        season_rule: "fixed",
        season_number: videoSeason(c),
        hold_for_review: c.hold,
        first_sync_mode: "all",
        first_sync_value: null,
        include_shorts: false,
        include_live: false,
      },
    ];
  }
  const rule = ruleOfChoice(c.seasonsChoice);
  const firstSyncValue =
    c.firstSync === "latest"
      ? c.latestCount.trim()
      : c.firstSync === "from_video"
        ? c.startVideo
        : null;
  const base = {
    season_rule: rule,
    hold_for_review: c.hold,
    first_sync_mode: c.firstSync,
    first_sync_value: firstSyncValue,
  } as const;

  const refs = c.picked.flatMap((id) => c.probe.playlists.find((p) => p.id === id) ?? []);
  const out: NewSourcePayload[] = refs.map((p, i) => ({
    ...base,
    url: p.url,
    season_number: seasonOf(c.seasons[p.id], i + 1),
    include_shorts: false,
    include_live: false,
  }));
  if (refs.length === 0 || c.outside) {
    out.push({
      ...base,
      url: c.url,
      season_number: lowestFreeSeason([...out.map((s) => s.season_number), ...c.usedSeasons]),
      include_shorts: c.shorts && c.probe.supports_sections,
      include_live: c.live && c.probe.supports_sections,
    });
  }
  return out;
}

/** The season a single video goes into: what was typed, else the lowest free one. */
const videoSeason = (c: SourceChoices) =>
  seasonOf(c.seasons[c.probe.id], lowestFreeSeason(c.usedSeasons));

/** A single video's season is already used in the show, or is not a number from 1 to 999. */
export const videoSeasonClash = (c: Pick<SourceChoices, "probe" | "seasons" | "usedSeasons">) =>
  c.probe.kind === "video" && c.usedSeasons.includes(seasonOf(c.seasons[c.probe.id], 0));

/** The seasons a freshly looked-up link starts with: a video starts on the lowest free one. */
export const initialSeasons = (probe: ShowProbe, usedSeasons: number[]): Record<string, string> =>
  probe.kind === "video" ? { [probe.id]: String(lowestFreeSeason(usedSeasons)) } : {};

/** The smallest season number not in `taken`. */
export function lowestFreeSeason(taken: Iterable<number>): number {
  const used = new Set(taken);
  let n = 1;
  while (used.has(n)) n++;
  return n;
}

/** The picked playlists whose season is already used in the show or by another picked one. */
export function clashingPlaylists(c: SourceChoices): string[] {
  if (c.seasonsChoice !== "playlist") return [];
  const numbers = c.picked.map((id) => seasonOf(c.seasons[id], 0));
  return c.picked.filter(
    (_, i) => c.usedSeasons.includes(numbers[i]!) || numbers.indexOf(numbers[i]!) !== i,
  );
}

/** Whether the form can be submitted: something to add, a usable first-sync choice, no clashing seasons. */
export function choicesReady(c: SourceChoices): boolean {
  if (c.probe.kind === "video") {
    return seasonOf(c.seasons[c.probe.id], 0) > 0 && !videoSeasonClash(c);
  }
  const needsPick = c.probe.playlists.length > 0 && c.picked.length === 0 && !c.outside;
  const missingStart = c.firstSync === "from_video" && !c.startVideo;
  const badCount = c.firstSync === "latest" && !(Number(c.latestCount) > 0);
  return !needsPick && !missingStart && !badCount && clashingPlaylists(c).length === 0;
}
