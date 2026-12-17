import { choiceOfRule, ruleOfChoice, seasonOf, type SeasonsChoice } from "@/lib/showSources";
import type { ShowSource, SourceChanges } from "@/types/shows";

/** What the Edit source form holds: the editable fields of a source, as the form shows them. */
export interface SourceDraft {
  seasonsChoice: SeasonsChoice;
  seasonNumber: string;
  hold: boolean;
  shorts: boolean;
  live: boolean;
}

const claims = (rule: ShowSource["season_rule"]) => rule === "fixed" || rule === "cuts";

export const draftOf = (s: ShowSource): SourceDraft => ({
  seasonsChoice: choiceOfRule(s.season_rule),
  seasonNumber: String(s.season_number),
  hold: s.hold_for_review,
  shorts: s.include_shorts,
  live: s.include_live,
});

/** The fields that differ from the saved source, and only those. */
export function changesOf(s: ShowSource, d: SourceDraft): SourceChanges {
  const rule = ruleOfChoice(d.seasonsChoice);
  const number = seasonOf(d.seasonNumber, s.season_number);
  const out: SourceChanges = {};
  if (rule !== s.season_rule) out.season_rule = rule;
  if (claims(rule) && !s.season_locked && number !== s.season_number) out.season_number = number;
  if (d.hold !== s.hold_for_review) out.hold_for_review = d.hold;
  if (d.shorts !== s.include_shorts) out.include_shorts = d.shorts;
  if (d.live !== s.include_live) out.include_live = d.live;
  return out;
}

/** Whether the season number is one the form can send. */
export const numberValid = (s: ShowSource, d: SourceDraft) =>
  !claims(ruleOfChoice(d.seasonsChoice)) || s.season_locked || seasonOf(d.seasonNumber, 0) > 0;

/** The season number is taken by something else; the source's own claim on it does not count. */
export function seasonClash(s: ShowSource, d: SourceDraft, inUse: number[]): boolean {
  if (!claims(ruleOfChoice(d.seasonsChoice)) || s.season_locked) return false;
  const n = seasonOf(d.seasonNumber, 0);
  if (n === 0) return false;
  const others = claims(s.season_rule) ? inUse.filter((x) => x !== s.season_number) : inUse;
  return others.includes(n);
}

/** Which kinds the form turns on or off, as the preview asks for them; null where nothing changes. */
export const previewAsk = (s: ShowSource, d: SourceDraft) => ({
  shorts: d.shorts !== s.include_shorts ? d.shorts : null,
  live: d.live !== s.include_live ? d.live : null,
});
