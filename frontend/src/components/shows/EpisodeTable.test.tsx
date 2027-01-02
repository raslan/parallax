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
  last_error: null,
  path: null,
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
    expect(screen.getByText("Missing").className).toContain("text-amber-500");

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

  it("offers the three moves on a filed row, with the other seasons to pick from", async () => {
    const moves = { seasons: [1, 2, 3], onMove: vi.fn(), onCut: vi.fn() };
    render(
      <EpisodeTable
        query=""
        onDelete={vi.fn()}
        onRedownload={vi.fn()}
        onForget={vi.fn()}
        moves={moves}
        episodes={[ep(1, 1, "filed", "Pick me"), ep(2, 2, "filed", "Other")]}
      />,
    );
    const open = () =>
      fireEvent.pointerDown(screen.getByLabelText("Actions for Pick me"), {
        button: 0,
        ctrlKey: false,
      });
    open();
    fireEvent.click(await screen.findByText("Move to new season"));
    expect(moves.onMove).toHaveBeenCalledWith([expect.objectContaining({ id: 1 })], null);
    open();
    fireEvent.click(await screen.findByText("Start new season here (and all after)"));
    expect(moves.onCut).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
    open();
    fireEvent.keyDown(await screen.findByText("Move to season…"), { key: "ArrowRight" });
    expect(await screen.findByText("Season 3")).toBeTruthy();
    expect(screen.queryByText("Season 1", { selector: "[role=menuitem]" })).toBeNull();
    fireEvent.click(screen.getByText("Season 2", { selector: "[role=menuitem]" }));
    expect(moves.onMove).toHaveBeenLastCalledWith([expect.objectContaining({ id: 1 })], 2);
  });

  it("offers no move on a missing row", async () => {
    render(
      <EpisodeTable
        query=""
        onDelete={vi.fn()}
        onRedownload={vi.fn()}
        onForget={vi.fn()}
        moves={{ seasons: [1], onMove: vi.fn(), onCut: vi.fn() }}
        episodes={[ep(1, 1, "missing", "Gone")]}
      />,
    );
    fireEvent.pointerDown(screen.getByLabelText("Actions for Gone"), { button: 0, ctrlKey: false });
    await screen.findByText("Forget");
    expect(screen.queryByText("Move to new season")).toBeNull();
  });

  it("lists videos with no season yet under Not filed yet, with their badge and reason", () => {
    render(
      <EpisodeTable
        query=""
        episodes={[
          { ...ep(1, 1, "filed", "Kept") },
          {
            ...ep(5, 1, "failed", "Broke"),
            season: null,
            episode: null,
            last_error: "The download did not finish.",
          },
          { ...ep(6, 1, "downloading", "Coming"), season: null, episode: null },
        ]}
      />,
    );
    expect(screen.getByText("Not filed yet")).toBeTruthy();
    expect(screen.getByText("Broke")).toBeTruthy();
    expect(screen.getByText("Coming")).toBeTruthy();
    expect(screen.getByText("Failed")).toBeTruthy();
    expect(screen.getByText("The download did not finish.")).toBeTruthy();
  });

  it("offers Forget on a failed video", async () => {
    const onForget = vi.fn();
    render(
      <EpisodeTable
        query=""
        onDelete={vi.fn()}
        onRedownload={vi.fn()}
        onForget={onForget}
        episodes={[ep(7, 1, "failed", "Broke")]}
      />,
    );
    fireEvent.pointerDown(screen.getByLabelText("Actions for Broke"), {
      button: 0,
      ctrlKey: false,
    });
    expect(screen.queryByText("Download again")).toBeNull();
    fireEvent.click(await screen.findByText("Forget"));
    expect(onForget).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }));
  });

  it("says nothing matches when the search empties every season", () => {
    render(<EpisodeTable query="zzz" episodes={[ep(1, 1, "filed", "Kept")]} />);
    expect(screen.getByText("No episode matches that search.")).toBeTruthy();
  });

  describe("selection", () => {
    const eps = [
      ep(1, 1, "filed", "Kept"),
      ep(2, 1, "missing", "Gone"),
      ep(3, 2, "failed", "Broke"),
      ep(4, 2, "downloading", "Busy"),
    ];
    const setup = (query = "") => {
      const onToggle = vi.fn();
      const onSetMany = vi.fn();
      render(
        <EpisodeTable
          query={query}
          episodes={eps}
          selection={{ selected: new Set([2]), onToggle, onSetMany }}
        />,
      );
      return { onToggle, onSetMany };
    };

    it("toggles a row and skips rows no action reaches", () => {
      const { onToggle } = setup();
      fireEvent.click(screen.getByLabelText("Select Kept"));
      expect(onToggle).toHaveBeenCalledWith(1);
      expect(screen.queryByLabelText("Select Busy")).toBeNull();
    });

    it("selects a whole season, and shows it half-picked", () => {
      const { onSetMany } = setup();
      const box = screen.getByLabelText("Select all in season 1");
      expect(box.getAttribute("data-state")).toBe("indeterminate");
      fireEvent.click(box);
      expect(onSetMany).toHaveBeenCalledWith([1, 2], true);
    });

    it("select all covers only the rows the search shows", () => {
      const { onSetMany } = setup("brok");
      fireEvent.click(screen.getByLabelText("Select all episodes"));
      expect(onSetMany).toHaveBeenCalledWith([3], true);
    });
  });
});
