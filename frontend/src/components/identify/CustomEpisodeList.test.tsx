// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CustomEpisodeList } from "./CustomEpisodeList";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

afterEach(cleanup);

const list = (onSetEpisode: (path: string, episode: number) => void) => (
  <CustomEpisodeList
    groups={[
      {
        seasonNumber: 1,
        folderName: null,
        rows: [1, 2, 3].map((n) => ({
          path: `/show/part ${n}.mkv`,
          episode: n,
          title: `Part ${n}`,
        })),
      },
    ]}
    favorites={new Set()}
    onTitleEdit={vi.fn()}
    onReorder={vi.fn()}
    onSetEpisode={onSetEpisode}
    onSort={vi.fn()}
    onReverse={vi.fn()}
    genericTitles={false}
    onGenericTitlesChange={vi.fn()}
    groupFoldersAsSeasons={false}
    onGroupFoldersAsSeasonsChange={vi.fn()}
    showFoldersAsSeasonsToggle={false}
    activeSort="manual"
    datesLoading={false}
    datesUnavailable={false}
    onSeasonNumberChange={vi.fn()}
    onSeasonReorder={vi.fn()}
    duplicateSeasons={[]}
  />
);

describe("CustomEpisodeList episode number", () => {
  const field = (n: number) =>
    screen.getAllByRole<HTMLInputElement>("spinbutton", { name: "S01E" })[n - 1]!;
  const type = (n: number, value: string) => {
    fireEvent.change(field(n), { target: { value } });
    fireEvent.blur(field(n));
  };

  it("moves the file to the number typed, kept within the season", () => {
    const onSetEpisode = vi.fn();
    render(list(onSetEpisode));
    type(1, "3");
    expect(onSetEpisode).toHaveBeenLastCalledWith("/show/part 1.mkv", 3);
    type(2, "99");
    expect(onSetEpisode).toHaveBeenLastCalledWith("/show/part 2.mkv", 3);
    type(3, "-4");
    expect(onSetEpisode).toHaveBeenLastCalledWith("/show/part 3.mkv", 1);
  });

  it.each(["", "0"])("changes nothing for %j", (value) => {
    const onSetEpisode = vi.fn();
    render(list(onSetEpisode));
    type(2, value);
    expect(onSetEpisode).not.toHaveBeenCalled();
    expect(field(2).value).toBe("2");
  });
});
