// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor, act } from "@testing-library/react";
import { QueryObserver } from "@tanstack/react-query";
import { observatoryApi, qk } from "@/lib/api";
import { useCurrentRoot } from "./useCurrentRoot";
import { useObservatoryFavorites } from "./useObservatoryFavorites";
import { useObservatoryFolder } from "./useObservatoryFolder";
import { useObservatoryAll } from "./useObservatoryAll";
import { mockObservatoryApi } from "@/test/mockObservatoryApi";
import { observatoryWrapper } from "@/test/observatoryWrapper";
import type { ObsFavoriteResult } from "@/types/observatory";
import { useSetFavorite } from "./useSetFavorite";

mockObservatoryApi();

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function setup() {
  const { client, wrapper } = observatoryWrapper("/observatory?root=1");
  const hook = renderHook(
    () => ({
      cur: useCurrentRoot(),
      folder: useObservatoryFolder("Travel/Japan 2023", {}, 1),
      favorites: useObservatoryFavorites(1),
      set: useSetFavorite(),
    }),
    { wrapper },
  );
  return { client, ...hook };
}

const rootKnown = (r: { current: { cur: ReturnType<typeof useCurrentRoot> } }) =>
  waitFor(() => expect(r.current.cur.rootId).toBe(1));

const TORII = "Travel/Japan 2023/torii gate.jpg";
const DONE: ObsFavoriteResult = { relPath: TORII, favorite: true };
const starred = (r: ReturnType<typeof setup>["result"]) =>
  r.current.folder.data?.entries.find((x) => x.relPath === TORII)?.favorite;
const inFavorites = (r: ReturnType<typeof setup>["result"]) =>
  r.current.favorites.data?.some((x) => x.relPath === TORII);

describe("useSetFavorite", () => {
  it("flips the star in every cached view before the request answers", async () => {
    let resolve: () => void = () => {};
    vi.spyOn(observatoryApi, "setFavorite").mockImplementation(
      () => new Promise<ObsFavoriteResult>((r) => (resolve = () => r(DONE))),
    );
    const { result } = setup();
    await rootKnown(result);
    await waitFor(() => expect(result.current.favorites.isSuccess).toBe(true));
    await waitFor(() => expect(result.current.folder.isSuccess).toBe(true));
    expect(starred(result)).toBe(false);

    act(() => result.current.set.mutate({ relPath: TORII, on: true }));
    await waitFor(() => expect(starred(result)).toBe(true));
    expect(inFavorites(result)).toBe(true);
    expect(result.current.set.isPending).toBe(true);
    resolve();
    await waitFor(() => expect(result.current.set.isPending).toBe(false));
  });

  it("only touches the cached views of the current library, and passes its id on", async () => {
    const spy = vi
      .spyOn(observatoryApi, "setFavorite")
      .mockImplementation(() => new Promise<ObsFavoriteResult>(() => {}));
    // Both libraries hold this path; the current one is 2.
    const { wrapper } = observatoryWrapper("/observatory?root=2");
    const { result } = renderHook(
      () => ({
        cur: useCurrentRoot(),
        first: useObservatoryFolder("Travel/Japan 2023", {}, 1),
        second: useObservatoryFolder("Travel/Japan 2023", {}, 2),
        set: useSetFavorite(),
      }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.first.isSuccess).toBe(true));
    await waitFor(() => expect(result.current.second.isSuccess).toBe(true));
    await waitFor(() => expect(result.current.cur.rootId).toBe(2));
    const flag = (d: typeof result.current.first.data) =>
      d?.entries.find((x) => x.relPath === TORII)?.favorite;

    act(() => result.current.set.mutate({ relPath: TORII, on: true }));
    await waitFor(() => expect(flag(result.current.second.data)).toBe(true));
    expect(flag(result.current.first.data)).toBe(false);
    expect(spy).toHaveBeenCalledWith(TORII, true, 2);
  });

  it("flips the star in the all-files cache of the current library only", async () => {
    const spy = vi
      .spyOn(observatoryApi, "setFavorite")
      .mockImplementation(() => new Promise<ObsFavoriteResult>(() => {}));
    // The same photo is in both libraries; the current one is 1.
    const { wrapper } = observatoryWrapper("/observatory?root=1");
    const { result } = renderHook(
      () => ({
        cur: useCurrentRoot(),
        first: useObservatoryAll("image", { sort: "added", dir: "desc" }, 1),
        second: useObservatoryAll("image", { sort: "added", dir: "desc" }, 2),
        set: useSetFavorite(),
      }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.first.isSuccess).toBe(true));
    await waitFor(() => expect(result.current.second.isSuccess).toBe(true));
    await rootKnown(result);
    const flag = (d: typeof result.current.first.data) =>
      d?.find((x) => x.relPath === TORII)?.favorite;
    expect(flag(result.current.first.data)).toBe(false);
    expect(flag(result.current.second.data)).toBe(false);

    act(() => result.current.set.mutate({ relPath: TORII, on: true }));
    await waitFor(() => expect(flag(result.current.first.data)).toBe(true));
    expect(flag(result.current.second.data)).toBe(false);
    // The all-files mapper keeps the folder a tile came from.
    expect(result.current.first.data?.find((x) => x.relPath === TORII)?.folderName).toBe(
      "Japan 2023",
    );
    expect(spy).toHaveBeenCalledWith(TORII, true, 1);
  });

  it("keeps a separate cache per root", () => {
    expect(qk.observatory.favorites()).not.toEqual(qk.observatory.favorites(2));
    expect(qk.observatory.search("a", 1)).not.toEqual(qk.observatory.search("a", 2));
    expect(qk.observatory.folder("x", {}, 1)).not.toEqual(qk.observatory.folder("x", {}, 2));
    expect(qk.observatory.peaks("x", 1)).not.toEqual(qk.observatory.peaks("x", 2));
    // the kind and path stay where the favorite patching and placeholder logic read them
    expect(qk.observatory.folder("x", {}, 2).slice(0, 3)).toEqual(["observatory", "folder", "x"]);
  });

  it("rolls back and invalidates when the request fails", async () => {
    vi.spyOn(observatoryApi, "setFavorite").mockRejectedValue(new Error("nope"));
    const { result, client } = setup();
    await rootKnown(result);
    await waitFor(() => expect(result.current.favorites.isSuccess).toBe(true));
    await waitFor(() => expect(result.current.folder.isSuccess).toBe(true));
    const invalidate = vi.spyOn(client, "invalidateQueries");

    act(() => result.current.set.mutate({ relPath: TORII, on: true }));
    await waitFor(() => expect(result.current.set.isError).toBe(true));
    expect(starred(result)).toBe(false);
    expect(inFavorites(result)).toBeFalsy();
    expect(invalidate).toHaveBeenCalledWith(
      expect.objectContaining({ queryKey: qk.observatory.all() }),
    );
  });

  it("refetches the views after a star but not the waveforms", async () => {
    const { result, client } = setup();
    await rootKnown(result);
    await waitFor(() => expect(result.current.folder.isSuccess).toBe(true));
    const peaks = vi.spyOn(observatoryApi, "peaks");
    const waveform = "Audio/Field recordings/rain on tin roof.flac";
    // An active observer, as a mounted waveform is: only those are refetched on invalidation.
    const observer = new QueryObserver(client, {
      queryKey: qk.observatory.peaks(waveform, 1),
      queryFn: () => observatoryApi.peaks(waveform, 1),
      staleTime: Infinity,
    });
    const unsubscribe = observer.subscribe(() => {});
    await waitFor(() => expect(observer.getCurrentResult().isSuccess).toBe(true));
    expect(peaks).toHaveBeenCalledTimes(1);
    const folder = vi.spyOn(observatoryApi, "folder");

    act(() => result.current.set.mutate({ relPath: TORII, on: true }));
    await waitFor(() => expect(result.current.set.isSuccess).toBe(true));
    await waitFor(() => expect(folder).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(peaks).toHaveBeenCalledTimes(1);
    unsubscribe();
  });
});
