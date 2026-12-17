// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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

  it("offers Download again and Forget on a missing row, Delete on a filed one", async () => {
    const actions = { onDelete: vi.fn(), onRedownload: vi.fn(), onForget: vi.fn() };
    render(
      <EpisodeTable
        query=""
        {...actions}
        episodes={[ep(1, 1, "filed", "Kept"), ep(2, 1, "missing", "Gone")]}
      />,
    );
    const open = (title: string) =>
      fireEvent.pointerDown(screen.getByLabelText(`Actions for ${title}`), {
        button: 0,
        ctrlKey: false,
      });
    expect(screen.getByText("Missing").className).toContain("text-warning");

    open("Gone");
    expect(screen.queryByText("Delete")).toBeNull();
    fireEvent.click(await screen.findByText("Forget"));
    expect(actions.onForget).toHaveBeenCalledWith(expect.objectContaining({ id: 2 }));
    open("Gone");
    fireEvent.click(await screen.findByText("Download again"));
    expect(actions.onRedownload).toHaveBeenCalledWith(expect.objectContaining({ id: 2 }));

    open("Kept");
    expect(screen.queryByText("Forget")).toBeNull();
    fireEvent.click(await screen.findByText("Delete"));
    expect(actions.onDelete).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
  });

  it("does not offer Download again for a video whose source is gone", async () => {
    render(
      <EpisodeTable
        query=""
        onDelete={vi.fn()}
        onRedownload={vi.fn()}
        onForget={vi.fn()}
        episodes={[{ ...ep(4, 1, "missing", "Orphan"), source_id: null }]}
      />,
    );
    fireEvent.pointerDown(screen.getByLabelText("Actions for Orphan"), {
      button: 0,
      ctrlKey: false,
    });
    expect(await screen.findByText("Forget")).toBeTruthy();
    expect(screen.queryByText("Download again")).toBeNull();
  });

  it("dims a deleted row and still offers Download again and Forget", async () => {
    render(
      <EpisodeTable
        query=""
        onDelete={vi.fn()}
        onRedownload={vi.fn()}
        onForget={vi.fn()}
        episodes={[ep(3, 1, "deleted", "Bin")]}
      />,
    );
    fireEvent.pointerDown(screen.getByLabelText("Actions for Bin"), { button: 0, ctrlKey: false });
    expect(await screen.findByText("Download again")).toBeTruthy();
    expect(screen.getByText("Forget")).toBeTruthy();
  });

  it("says nothing matches when the search empties every season", () => {
    render(<EpisodeTable query="zzz" episodes={[ep(1, 1, "filed", "Kept")]} />);
    expect(screen.getByText("No episode matches that search.")).toBeTruthy();
  });
});
