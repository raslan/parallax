import { describe, expect, it } from "vitest";
import { cutSummary, moveSummary } from "./showMove";
import type { ShowMoveResult } from "@/types/shows";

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
