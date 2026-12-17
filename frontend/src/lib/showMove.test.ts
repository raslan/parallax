import { describe, expect, it } from "vitest";
import { cutSummary, moveSummary } from "./showMove";
import type { EpisodeState, ShowEpisode } from "@/types/shows";

const ep = (season: number, episode: number, state: EpisodeState = "filed"): ShowEpisode =>
  ({ id: season * 100 + episode, title: `T${episode}`, season, episode, state }) as ShowEpisode;

const season2 = [1, 2, 3, 4, 5, 6].map((n) => ep(2, n));
const at = (i: number) => season2[i] as ShowEpisode;

describe("moveSummary", () => {
  it("states the move and the renumbering that closes the gap", () => {
    expect(moveSummary([at(3)], season2, null)).toBe(
      "Move 1 episode to a new season. Only this episode moves. Season 2 renumbers E5..E6 to close the gap.",
    );
  });

  it("names an existing target and says nothing of renumbering the last episode", () => {
    expect(moveSummary([at(5), at(4)], season2, 3)).toBe(
      "Move 2 episodes to Season 3, after its last episode. Season 2 keeps its numbers.",
    );
  });

  it("says when a season is emptied", () => {
    expect(moveSummary([ep(1, 1)], [ep(1, 1)], null)).toContain("Season 1 is left empty");
  });

  it("counts a held episode among the ones that renumber", () => {
    const all = [ep(2, 1), ep(2, 2, "held")];
    expect(moveSummary([all[0] as ShowEpisode], all, null)).toContain("E2..E2");
  });

  it("counts a missing episode among the ones that renumber", () => {
    const all = [ep(2, 1), ep(2, 2), ep(2, 3, "missing")];
    expect(moveSummary([all[0] as ShowEpisode], all, null)).toContain("E2..E3");
  });
});

describe("cutSummary", () => {
  it("says the season is removed when the cut is at its first episode", () => {
    expect(cutSummary(at(0), season2)).toContain("Season 2 is left empty and is removed.");
  });

  it("counts the later episodes that go along", () => {
    expect(cutSummary(at(3), season2)).toBe(
      "Move T4 and the 2 episodes after it to a new season, in the same order. Season 2 keeps its numbers.",
    );
  });
});
