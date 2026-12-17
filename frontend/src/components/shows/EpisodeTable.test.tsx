// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { EpisodeTable } from "./EpisodeTable";
import type { EpisodeState, ShowEpisode } from "@/types/shows";

afterEach(cleanup);

const ep = (id: number, season: number, state: EpisodeState, title: string): ShowEpisode => ({
  id,
  video_id: `v${id}`,
  title,
  uploader: null,
  upload_date: null,
  duration: 65,
  thumbnail_url: null,
  season,
  season_title: null,
  episode: id,
  state,
  source_id: 1,
});

describe("EpisodeTable", () => {
  it("lists episodes by season with a badge for states that need one", () => {
    render(
      <EpisodeTable
        query=""
        episodes={[
          ep(1, 1, "filed", "Kept"),
          ep(2, 1, "missing", "Gone"),
          ep(3, 3, "deleted", "Bin"),
        ]}
      />,
    );
    expect(screen.getByText("Season 1")).toBeTruthy();
    expect(screen.getByText("Season 3")).toBeTruthy();
    expect(screen.getByText("Missing")).toBeTruthy();
    expect(screen.getByText("Deleted")).toBeTruthy();
    expect(screen.queryByText("Failed")).toBeNull();
  });

  it("says nothing matches when the search empties every season", () => {
    render(<EpisodeTable query="zzz" episodes={[ep(1, 1, "filed", "Kept")]} />);
    expect(screen.getByText("No episode matches that search.")).toBeTruthy();
  });
});
