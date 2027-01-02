// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { CustomEpisodeList } from "@/components/identify/CustomEpisodeList";
import { MatchBoard } from "@/components/identify/MatchBoard";
import { PreviewSheet } from "@/components/identify/PreviewSheet";
import { SkippedImages } from "@/components/SkippedImages";
import { MergeOrderRow } from "@/components/splice/MergeOrderRow";
import { MatchRow } from "@/components/subtitles/MatchRow";
import type { ImageFile } from "@/types/image";
import type { VideoFile } from "@/types/file";
import type { MatchRowState } from "@/types/subtitle";

vi.mock("@/components/VirtualizedGrid", () => ({
  VirtualizedGrid: <T,>({
    items,
    renderItem,
  }: {
    items: T[];
    renderItem: (i: T) => React.ReactNode;
  }) => (
    <div>
      {items.map((i, n) => (
        <div key={n}>{renderItem(i)}</div>
      ))}
    </div>
  ),
}));

afterEach(cleanup);

const marks = () => screen.queryAllByRole("img", { name: "Observatory favorite" });
const none = () => {};
const STARRED: ReadonlySet<string> = new Set(["/in/a.mkv"]);

describe("the favorite mark", () => {
  it("shows on a splice row", () => {
    const file = { id: 1, filename: "a.mkv", duration: 1, favorite: true } as VideoFile;
    render(
      <MergeOrderRow
        file={file}
        position={1}
        count={1}
        found={false}
        onMove={none}
        info={undefined}
        isReference={false}
        showReferencePick={false}
        audioPick={undefined}
        onPickAudio={none}
        onRemove={none}
        onPickReference={none}
      />,
    );
    expect(marks()).toHaveLength(1);
  });

  it("shows on a matched and an unassigned Identify row", () => {
    render(
      <MatchBoard
        files={["/in/a.mkv", "/in/b.mkv"]}
        episodes={[
          { season_number: 1, episode_number: 1, name: "One", overview: "", still_path: null },
        ]}
        mediaType="movie"
        assignments={{}}
        onAssignmentsChange={none}
        favorites={STARRED}
      />,
    );
    expect(marks()).toHaveLength(1);
  });

  it("shows on a custom show row", () => {
    render(
      <CustomEpisodeList
        groups={[
          {
            seasonNumber: 1,
            folderName: null,
            rows: [
              { path: "/in/a.mkv", episode: 1, title: "A" },
              { path: "/in/b.mkv", episode: 2, title: "B" },
            ],
          },
        ]}
        favorites={STARRED}
        onTitleEdit={none}
        onReorder={none}
        onSetEpisode={none}
        onSort={none}
        onReverse={none}
        genericTitles={false}
        onGenericTitlesChange={none}
        groupFoldersAsSeasons={false}
        onGroupFoldersAsSeasonsChange={none}
        showFoldersAsSeasonsToggle={false}
        activeSort="name"
        datesLoading={false}
        datesUnavailable={false}
        onSeasonNumberChange={none}
        onSeasonReorder={none}
        duplicateSeasons={[]}
      />,
    );
    expect(marks()).toHaveLength(1);
  });

  it("shows on a rename preview row", () => {
    render(
      <PreviewSheet
        open
        onOpenChange={none}
        loadingPreview={false}
        fileOps={[
          { old_path: "/in/a.mkv", new_path: "/in/A.mkv" },
          { old_path: "/in/b.mkv", new_path: "/in/B.mkv" },
        ]}
        folderOps={[]}
        nfoOps={[]}
        imagePaths={[]}
        unplacedSubtitles={[]}
        loadingApply={false}
        onApply={none}
        result={null}
        onReset={none}
        error=""
        favorites={STARRED}
      />,
    );
    expect(marks()).toHaveLength(1);
  });

  it("shows on a skipped image", () => {
    const files = [
      { id: 1, filename: "a.jpg", favorite: true },
      { id: 2, filename: "b.jpg", favorite: false },
    ] as ImageFile[];
    render(
      <SkippedImages
        skipped={[
          { id: 1, reason: "x" },
          { id: 2, reason: "y" },
        ]}
        files={files}
      />,
    );
    expect(marks()).toHaveLength(1);
  });

  it("shows on a subtitle match row", () => {
    const cell = {
      video: "/in/a.mkv",
      filename: "a.mkv",
      language: "en",
      status: "has_real",
    } as MatchRowState;
    render(
      <MatchRow
        cells={[cell]}
        favorites={STARRED}
        wanted={["en"]}
        keepExisting
        checksSkipped
        onToggleUse={none}
        onFindAnother={none}
        onCompare={none}
      />,
    );
    expect(marks()).toHaveLength(1);
  });
});
