import { describe, expect, it } from "vitest";
import { cutSummary, moveSummary, renumberLines, renumberSummary } from "./showMove";
import type { ShowMoveResult, SourceRenumberPreview } from "@/types/shows";

const renumber = (over: Partial<SourceRenumberPreview>): SourceRenumberPreview => ({
  season: 3,
  to: 5,
  renamed: 12,
  files: 12,
  held: 0,
  records: 0,
  refusal: null,
  ...over,
});

describe("renumberLines", () => {
  it("states the rename from the server's counts", () => {
    expect(renumberLines(renumber({}))).toEqual([
      "12 videos in Season 3 will be renamed to Season 5; the files on disk are renamed too.",
    ]);
    expect(renumberLines(renumber({ renamed: 1 }))[0]).toMatch(/^1 video in Season 3 will be/);
  });

  it("adds the held videos and the other records when there are some", () => {
    const lines = renumberLines(renumber({ held: 2, records: 3 }));
    expect(lines).toEqual([
      "12 videos in Season 3 will be renamed to Season 5; the files on disk are renamed too.",
      "2 held videos keep their files and take Season 5 when approved.",
      "3 other records are renumbered too; they have no files.",
    ]);
    expect(renumberLines(renumber({ held: 1, records: 1 })).slice(1)).toEqual([
      "1 held video keeps its file and takes Season 5 when approved.",
      "1 other record is renumbered too; it has no files.",
    ]);
  });

  it("says so when no video is filed yet, and joins the lines for the confirm", () => {
    expect(renumberLines(renumber({ renamed: 0, held: 0 }))[0]).toBe(
      "Season 3 becomes Season 5. No videos are filed in it, so no files are renamed.",
    );
    expect(renumberSummary(renumber({ held: 2 }))).toBe(
      "12 videos in Season 3 will be renamed to Season 5; the files on disk are renamed too. 2 held videos keep their files and take Season 5 when approved.",
    );
  });
});

const plan = (over: Partial<ShowMoveResult>): ShowMoveResult => ({
  season: 3,
  moved: 1,
  renumbered: 0,
  sources: [2],
  shifted: [],
  emptied: [],
  ...over,
});

describe("moveSummary", () => {
  it("states the move and the season that renumbers", () => {
    expect(moveSummary(plan({ shifted: [2], renumbered: 2 }), null)).toBe(
      "Move 1 episode to a new season. Only this episode moves. Season 2 renumbers to close the gap.",
    );
  });

  it("names an existing target and a season that keeps its numbers", () => {
    expect(moveSummary(plan({ moved: 2 }), 3)).toBe(
      "Move 2 episodes to Season 3, after its last episode. Season 2 keeps its numbers.",
    );
  });

  it("says a season is removed only when the server reports it emptied", () => {
    expect(moveSummary(plan({ emptied: [2] }), null)).toContain("Season 2 is left empty");
    expect(moveSummary(plan({ emptied: [] }), null)).not.toContain("empty");
  });
});

describe("cutSummary", () => {
  it("counts the later episodes that go along", () => {
    expect(cutSummary(plan({ moved: 3 }), "T4")).toBe(
      "Move T4 and the 2 episodes after it to a new season, in the same order. Season 2 keeps its numbers.",
    );
  });
});
