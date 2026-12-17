import { describe, expect, it } from "vitest";
import { dropVideo, NEW_SEASON_ZONE, stagedChanges, startLayout, toPayload } from "./showReorder";
import type { ShowEpisode } from "@/types/shows";

const ep = (id: number, season: number, episode: number, state = "filed"): ShowEpisode =>
  ({ id, season, episode, state, title: `T${id}` }) as ShowEpisode;

const episodes = [
  ep(3, 1, 3),
  ep(1, 1, 1),
  ep(2, 1, 2),
  ep(4, 1, 4, "missing"),
  ep(5, 2, 1),
  ep(6, 2, 2, "held"),
];

describe("startLayout", () => {
  it("lists filed videos by episode and keeps seasons that hold none", () => {
    expect(startLayout([...episodes, ep(9, 3, 1, "missing")])).toEqual([
      { key: "s1", season: 1, ids: [1, 2, 3] },
      { key: "s2", season: 2, ids: [5] },
      { key: "s3", season: 3, ids: [] },
    ]);
  });
});

describe("dropVideo", () => {
  const start = startLayout(episodes);

  it("moves within a season to the place of the row it is dropped on", () => {
    expect(dropVideo(start, 3, 1)[0]?.ids).toEqual([3, 1, 2]);
  });

  it("moves into another season before the row it is dropped on", () => {
    const got = dropVideo(start, 1, 5);
    expect(got[0]?.ids).toEqual([2, 3]);
    expect(got[1]?.ids).toEqual([1, 5]);
  });

  it("appends when dropped on a season itself", () => {
    expect(dropVideo(start, 1, "s2")[1]?.ids).toEqual([5, 1]);
  });

  it("starts a new season, and drops it again when it empties", () => {
    const made = dropVideo(start, 2, NEW_SEASON_ZONE);
    expect(made[2]).toEqual({ key: "new1", season: null, ids: [2] });
    const back = dropVideo(made, 2, 1);
    expect(back).toHaveLength(2);
    expect(back[0]?.ids).toEqual([2, 1, 3]);
  });

  it("keeps an emptied existing season", () => {
    expect(dropVideo(start, 5, 1)[1]).toEqual({ key: "s2", season: 2, ids: [] });
  });
});

describe("stagedChanges and toPayload", () => {
  const start = startLayout(episodes);
  it("counts only videos that are not where they began", () => {
    expect(stagedChanges(start, start)).toBe(0);
    expect(stagedChanges(start, dropVideo(start, 3, 1))).toBe(3);
  });
  it("sends the whole layout with null for a new season", () => {
    expect(toPayload(dropVideo(start, 2, NEW_SEASON_ZONE))).toEqual([
      { season: 1, video_ids: [1, 3] },
      { season: 2, video_ids: [5] },
      { season: null, video_ids: [2] },
    ]);
  });
});
