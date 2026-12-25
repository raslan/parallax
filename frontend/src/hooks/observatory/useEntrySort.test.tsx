// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { AUDIO_SORTS } from "@/lib/fileSort";
import { useEntrySort } from "./useEntrySort";

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("useEntrySort", () => {
  it("starts at added, newest first, with nothing saved", () => {
    const { result } = renderHook(() => useEntrySort());
    expect(result.current.sort).toBe("added");
    expect(result.current.dir).toBe("desc");
  });

  it("remembers the key and the direction it was left in", () => {
    const first = renderHook(() => useEntrySort());
    act(() => first.result.current.setSort("size"));
    act(() => first.result.current.toggleDir());
    expect(first.result.current.dir).toBe("asc");
    first.unmount();
    const again = renderHook(() => useEntrySort());
    expect(again.result.current.sort).toBe("size");
    expect(again.result.current.dir).toBe("asc");
  });

  it("opens on the default where the remembered key is not offered, and keeps it for the rest", () => {
    localStorage.setItem(
      "parallax-observatory-sort",
      '{"sort":"resolution","dir":"asc","favoritesFirst":true}',
    );
    const audio = renderHook(() => useEntrySort(AUDIO_SORTS)).result.current;
    expect(audio).toMatchObject({ sort: "added", dir: "desc", favoritesFirst: true });
    const media = renderHook(() => useEntrySort()).result.current;
    expect(media).toMatchObject({ sort: "resolution", dir: "asc" });
  });

  it("remembers Favorites first, which a new key or direction leaves alone", () => {
    const first = renderHook(() => useEntrySort());
    expect(first.result.current.favoritesFirst).toBe(false);
    act(() => first.result.current.toggleFavoritesFirst());
    act(() => first.result.current.setSort("size"));
    act(() => first.result.current.toggleDir());
    first.unmount();
    const again = renderHook(() => useEntrySort());
    expect(again.result.current.favoritesFirst).toBe(true);
    act(() => again.result.current.toggleFavoritesFirst());
    expect(again.result.current).toMatchObject({
      sort: "size",
      dir: "asc",
      favoritesFirst: false,
    });
  });

  it("reads a sort saved without Favorites first as off", () => {
    localStorage.setItem("parallax-observatory-sort", '{"sort":"size","dir":"asc"}');
    const { result } = renderHook(() => useEntrySort());
    expect(result.current).toMatchObject({ sort: "size", dir: "asc", favoritesFirst: false });
  });

  it("still works for the session when the browser refuses to store", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("nope");
    });
    const { result } = renderHook(() => useEntrySort());
    act(() => result.current.setSort("name"));
    expect(result.current.dir).toBe("asc");
  });

  it("each key starts in its own direction", () => {
    const { result } = renderHook(() => useEntrySort());
    act(() => result.current.setSort("size"));
    expect(result.current.dir).toBe("desc");
    act(() => result.current.setSort("extension"));
    expect(result.current.dir).toBe("asc");
  });

  it("the toggle flips the direction, and a new key starts fresh again", () => {
    const { result } = renderHook(() => useEntrySort());
    act(() => result.current.setSort("duration"));
    act(() => result.current.toggleDir());
    expect(result.current.dir).toBe("asc");
    act(() => result.current.toggleDir());
    expect(result.current.dir).toBe("desc");
    act(() => result.current.toggleDir());
    act(() => result.current.setSort("bitrate"));
    expect(result.current.dir).toBe("desc");
  });
});
