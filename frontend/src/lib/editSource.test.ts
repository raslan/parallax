import { describe, expect, it } from "vitest";
import {
  canMoveExisting,
  changesOf,
  draftOf,
  numberValid,
  previewAsk,
  renumberTo,
  seasonClash,
} from "./editSource";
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

describe("moving the videos already in a season", () => {
  const locked = source({ season_locked: true });
  const moving = (over = {}) => ({ ...draftOf(locked), moveExisting: true, ...over });

  it("starts off", () => {
    expect(draftOf(locked).moveExisting).toBe(false);
  });

  it("is offered for a locked fixed or cuts source whose rule is not being changed", () => {
    expect(canMoveExisting(locked, draftOf(locked))).toBe(true);
    const cuts = source({ season_locked: true, season_rule: "cuts" });
    expect(canMoveExisting(cuts, draftOf(cuts))).toBe(true);
    expect(canMoveExisting(source(), draftOf(source()))).toBe(false);
    expect(canMoveExisting(locked, { ...draftOf(locked), seasonsChoice: "uploader" })).toBe(false);
    const year = source({ season_locked: true, season_rule: "year" });
    expect(canMoveExisting(year, draftOf(year))).toBe(false);
  });

  it("asks for the number only when ticked and different", () => {
    expect(renumberTo(locked, moving({ seasonNumber: "5" }))).toBe(5);
    expect(renumberTo(locked, moving())).toBeNull();
    expect(renumberTo(locked, { ...draftOf(locked), seasonNumber: "5" })).toBeNull();
    expect(renumberTo(locked, moving({ seasonNumber: "5", seasonsChoice: "year" }))).toBeNull();
    expect(renumberTo(locked, moving({ seasonNumber: "" }))).toBeNull();
    expect(
      renumberTo(source(), { ...draftOf(source()), moveExisting: true, seasonNumber: "5" }),
    ).toBeNull();
  });

  it("sends the number with the flag, and nothing without the tick", () => {
    expect(changesOf(locked, moving({ seasonNumber: "5" }))).toEqual({
      season_number: 5,
      move_existing: true,
    });
    expect(changesOf(locked, moving({ seasonNumber: "5", hold: true }))).toEqual({
      season_number: 5,
      move_existing: true,
      hold_for_review: true,
    });
    expect(changesOf(locked, { ...draftOf(locked), seasonNumber: "5" })).toEqual({});
    expect(changesOf(locked, moving())).toEqual({});
  });

  it("keeps the flag out of a rule change", () => {
    expect(changesOf(locked, moving({ seasonNumber: "5", seasonsChoice: "uploader" }))).toEqual({
      season_rule: "uploader",
    });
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
