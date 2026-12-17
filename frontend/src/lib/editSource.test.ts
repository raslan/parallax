import { describe, expect, it } from "vitest";
import { changesOf, draftOf, numberValid, previewAsk, seasonClash } from "./editSource";
import type { ShowSource } from "@/types/shows";

const source = (over: Partial<ShowSource> = {}): ShowSource => ({
  id: 1,
  show_id: 1,
  position: 0,
  url: "https://y/@a",
  kind: "channel",
  title: "Alpha",
  season_rule: "fixed",
  season_number: 3,
  hold_for_review: false,
  include_shorts: false,
  include_live: false,
  first_sync_mode: "all",
  first_sync_value: null,
  first_synced_at: null,
  season_locked: false,
  ...over,
});

describe("changesOf", () => {
  it("is empty for an untouched draft", () => {
    const s = source();
    expect(changesOf(s, draftOf(s))).toEqual({});
  });

  it("holds only what differs", () => {
    const s = source();
    const d = { ...draftOf(s), hold: true, seasonNumber: "5", live: true };
    expect(changesOf(s, d)).toEqual({
      hold_for_review: true,
      season_number: 5,
      include_live: true,
    });
  });

  it("maps the one-season choice to the fixed rule and back", () => {
    const s = source({ season_rule: "year" });
    expect(draftOf(s).seasonsChoice).toBe("year");
    expect(changesOf(s, { ...draftOf(s), seasonsChoice: "playlist" })).toEqual({
      season_rule: "fixed",
    });
  });

  it("never sends a season number the rule does not use or the season has fixed", () => {
    const s = source();
    expect(changesOf(s, { ...draftOf(s), seasonsChoice: "uploader", seasonNumber: "9" })).toEqual({
      season_rule: "uploader",
    });
    const locked = source({ season_locked: true });
    expect(changesOf(locked, { ...draftOf(locked), seasonNumber: "9" })).toEqual({});
  });
});

describe("seasonClash", () => {
  it("leaves the source's own season out of the numbers in use", () => {
    const s = source();
    expect(seasonClash(s, draftOf(s), [1, 3])).toBe(false);
    expect(seasonClash(s, { ...draftOf(s), seasonNumber: "1" }, [1, 3])).toBe(true);
  });

  it("counts the number when the source does not claim one yet", () => {
    const s = source({ season_rule: "uploader" });
    expect(seasonClash(s, { ...draftOf(s), seasonsChoice: "playlist" }, [3])).toBe(true);
  });

  it("is off for a rule without a number and for a locked season", () => {
    const s = source();
    expect(seasonClash(s, { ...draftOf(s), seasonsChoice: "year", seasonNumber: "1" }, [1])).toBe(
      false,
    );
    const locked = source({ season_locked: true });
    expect(seasonClash(locked, { ...draftOf(locked), seasonNumber: "1" }, [1])).toBe(false);
  });
});

describe("numberValid and previewAsk", () => {
  it("wants a whole number from 1 to 999 when the rule has one", () => {
    const s = source();
    expect(numberValid(s, { ...draftOf(s), seasonNumber: "" })).toBe(false);
    expect(numberValid(s, { ...draftOf(s), seasonNumber: "1000" })).toBe(false);
    expect(numberValid(s, { ...draftOf(s), seasonNumber: "12" })).toBe(true);
    expect(numberValid(s, { ...draftOf(s), seasonsChoice: "year", seasonNumber: "" })).toBe(true);
  });

  it("asks only for the kinds that changed", () => {
    const s = source({ include_live: true });
    expect(previewAsk(s, { ...draftOf(s), shorts: true })).toEqual({ shorts: true, live: null });
    expect(previewAsk(s, { ...draftOf(s), live: false })).toEqual({ shorts: null, live: false });
    expect(previewAsk(s, draftOf(s))).toEqual({ shorts: null, live: null });
  });
});
