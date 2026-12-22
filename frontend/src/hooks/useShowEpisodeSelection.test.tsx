// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { useShowEpisodeSelection } from "./useShowEpisodeSelection";
import type { EpisodeState, ShowEpisode } from "@/types/shows";

afterEach(cleanup);

const ep = (id: number, state: EpisodeState, source_id: number | null = 1): ShowEpisode => ({
  id,
  video_id: `v${id}`,
  title: `T${id}`,
  uploader: null,
  upload_date: null,
  duration: 1,
  thumbnail_url: null,
  season: id < 3 ? 1 : 2,
  season_title: null,
  episode: id,
  state,
  source_id,
  last_error: null,
  path: null,
});

const LIST = [ep(1, "filed"), ep(2, "missing"), ep(3, "failed"), ep(4, "deleted", null)];
const ids = (rows: ShowEpisode[]) => rows.map((e) => e.id);

describe("useShowEpisodeSelection", () => {
  it("groups the picked rows by the action that fits them", () => {
    const { result } = renderHook(() => useShowEpisodeSelection(LIST));
    act(() => result.current.setMany([1, 2, 3, 4], true));
    expect(ids(result.current.picked)).toEqual([1, 2, 3, 4]);
    expect(ids(result.current.forgettable)).toEqual([2, 3, 4]);
    expect(ids(result.current.deletable)).toEqual([1]);
    expect(ids(result.current.fetchable)).toEqual([2]);
  });

  it("select all on the shown rows keeps picks the search hides, and clearing them keeps the rest", () => {
    const { result } = renderHook(() => useShowEpisodeSelection(LIST));
    act(() => result.current.setMany([1], true));
    act(() => result.current.setMany([3], true));
    expect(ids(result.current.picked)).toEqual([1, 3]);
    act(() => result.current.setMany([3], false));
    expect(ids(result.current.picked)).toEqual([1]);
  });

  it("selects a whole season without touching the others", () => {
    const { result } = renderHook(() => useShowEpisodeSelection(LIST));
    act(() => result.current.setMany([3, 4], true));
    act(() => result.current.setMany([1, 2], true));
    expect(ids(result.current.picked)).toEqual([1, 2, 3, 4]);
    act(() => result.current.setMany([1, 2], false));
    expect(ids(result.current.picked)).toEqual([3, 4]);
  });

  it("drops a pick whose episode is gone from the list", () => {
    const { result, rerender } = renderHook(({ list }) => useShowEpisodeSelection(list), {
      initialProps: { list: LIST },
    });
    act(() => result.current.setMany([1, 2], true));
    rerender({ list: LIST.filter((e) => e.id !== 2) });
    expect(ids(result.current.picked)).toEqual([1]);
    expect(ids(result.current.forgettable)).toEqual([]);
  });

  it("clear empties the pick", () => {
    const { result } = renderHook(() => useShowEpisodeSelection(LIST));
    act(() => result.current.setMany([1, 2], true));
    act(() => result.current.clear());
    expect(result.current.picked).toEqual([]);
  });
});
