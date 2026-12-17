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

  it("offers Start new season here only for a source with the cuts rule", async () => {
    const onCut = vi.fn();
    const open = (title: string) =>
      fireEvent.pointerDown(screen.getByLabelText(`Actions for ${title}`), {
        button: 0,
        ctrlKey: false,
      });
    render(
      <EpisodeTable
        query=""
        onDelete={vi.fn()}
        onRedownload={vi.fn()}
        onForget={vi.fn()}
        cutSources={new Map([[1, []]])}
        onCut={onCut}
        episodes={[ep(1, 1, "filed", "Cut here"), { ...ep(2, 1, "filed", "Plain"), source_id: 2 }]}
      />,
    );
    open("Plain");
    expect(screen.queryByText("Start new season here")).toBeNull();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    open("Cut here");
    fireEvent.click(await screen.findByText("Start new season here"));
    expect(onCut).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }), true);
  });

  it("offers to undo a season start on a video that already is one", async () => {
    const onCut = vi.fn();
    render(
      <EpisodeTable
        query=""
        onDelete={vi.fn()}
        onRedownload={vi.fn()}
        onForget={vi.fn()}
        cutSources={new Map([[1, ["v1"]]])}
        onCut={onCut}
        episodes={[ep(1, 1, "filed", "Cut here")]}
      />,
    );
    fireEvent.pointerDown(screen.getByLabelText("Actions for Cut here"), {
      button: 0,
      ctrlKey: false,
    });
    fireEvent.click(await screen.findByText("Remove season start"));
    expect(onCut).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }), false);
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
