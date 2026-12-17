import type { FirstSyncMode, NewSourcePayload, ShowProbe } from "@/types/shows";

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
  /** Fixed season numbers the show already uses, saved sources of this session included. */
  usedSeasons: number[];
  /** Links already saved in this session; they no longer count against `usedSeasons`. */
  saved: string[];
}

const seasonOf = (raw: string | undefined, fallback: number) => {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 999 ? n : fallback;
};

/** The sources a filled-in Add source form stands for, in position order. */
export function buildSourcePayloads(c: SourceChoices): NewSourcePayload[] {
  const rule = c.seasonsChoice === "playlist" ? "fixed" : c.seasonsChoice;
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

/** The smallest season number not in `taken`. */
export function lowestFreeSeason(taken: Iterable<number>): number {
  const used = new Set(taken);
  let n = 1;
  while (used.has(n)) n++;
  return n;
}

/** Whether two of the new sources share a season, or one is already used in the show. */
export function seasonsClash(c: SourceChoices): boolean {
  if (c.seasonsChoice !== "playlist") return false;
  const seasons = buildSourcePayloads(c)
    .filter((s) => !c.saved.includes(s.url))
    .map((s) => s.season_number);
  return new Set(seasons).size !== seasons.length || seasons.some((n) => c.usedSeasons.includes(n));
}

/** Whether the form can be submitted: something to add, a usable first-sync choice, no clashing seasons. */
export function choicesReady(c: SourceChoices): boolean {
  const needsPick = c.probe.playlists.length > 0 && c.picked.length === 0 && !c.outside;
  const missingStart = c.firstSync === "from_video" && !c.startVideo;
  const badCount = c.firstSync === "latest" && !(Number(c.latestCount) > 0);
  return !needsPick && !missingStart && !badCount && !seasonsClash(c);
}
