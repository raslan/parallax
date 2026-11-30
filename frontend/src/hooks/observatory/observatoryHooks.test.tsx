// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { observatoryApi } from "@/lib/api/observatory";
import { qk } from "@/lib/api";
import { useObservatoryAll } from "./useObservatoryAll";
import { useObservatoryFolder } from "./useObservatoryFolder";
import { useObservatorySearch } from "./useObservatorySearch";
import { useObservatoryFavorites } from "./useObservatoryFavorites";
import { mockObservatoryApi } from "@/test/mockObservatoryApi";
import { observatoryWrapper } from "@/test/observatoryWrapper";
import { useCurrentRoot } from "./useCurrentRoot";
import { useFolderAlias } from "./useFolderAlias";
import { useSubtitleTracks } from "./useSubtitleTracks";

mockObservatoryApi();

const wrapperFor = (url?: string) => observatoryWrapper(url).wrapper;

afterEach(cleanup);

describe("observatory hooks", () => {
  it("loads a folder", async () => {
    const { result } = renderHook(() => useObservatoryFolder("Travel", {}, 1), {
      wrapper: wrapperFor(),
    });
    expect(result.current.isPending).toBe(true);
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data!.folder.relPath).toBe("Travel");
  });

  it("does not search until the query has text", async () => {
    const { result, rerender } = renderHook(({ q }) => useObservatorySearch(q, 1), {
      wrapper: wrapperFor(),
      initialProps: { q: "  " },
    });
    expect(result.current.fetchStatus).toBe("idle");
    rerender({ q: "rain" });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data!.audio.length).toBeGreaterThan(0);
  });

  it("loads favorites", async () => {
    const { result } = renderHook(() => useObservatoryFavorites(1), { wrapper: wrapperFor() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data!.some((e) => e.missing)).toBe(true);
  });

  it("sets an alias and the folder read reflects it", async () => {
    const wrapper = wrapperFor();
    const folder = renderHook(() => useObservatoryFolder("Family", {}, 1), { wrapper });
    const alias = renderHook(() => ({ set: useFolderAlias(), cur: useCurrentRoot() }), {
      wrapper,
    });
    await waitFor(() => expect(folder.result.current.isSuccess).toBe(true));
    await waitFor(() => expect(alias.result.current.cur.rootId).toBe(1));
    alias.result.current.set.mutate({ folder: "Family", name: "Us" });
    await waitFor(() => expect(folder.result.current.data!.folder.alias).toBe("Us"));
    alias.result.current.set.mutate({ folder: "Family", name: null });
    await waitFor(() => expect(folder.result.current.data!.folder.alias).toBeNull());
  });

  it("reads each library from its own tree", async () => {
    const wrapper = wrapperFor();
    const first = renderHook(() => useObservatoryFolder("Travel/Japan 2023", {}, 1), { wrapper });
    const second = renderHook(() => useObservatoryFolder("Travel/Japan 2023", {}, 2), { wrapper });
    const missing = renderHook(() => useObservatoryFolder("Recipes", {}, 1), { wrapper });
    await waitFor(() => expect(first.result.current.isSuccess).toBe(true));
    await waitFor(() => expect(second.result.current.isSuccess).toBe(true));
    await waitFor(() => expect(missing.result.current.isError).toBe(true));
    expect(first.result.current.data!.entries.length).toBeGreaterThan(1);
    expect(second.result.current.data!.entries.map((e) => e.name)).toEqual(["torii gate.jpg"]);
  });

  it("starts pending when the library changes, never showing the old library's folder", async () => {
    const { result, rerender } = renderHook(
      ({ rootId }) => useObservatoryFolder("Travel/Japan 2023", {}, rootId),
      { wrapper: wrapperFor(), initialProps: { rootId: 1 } },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    rerender({ rootId: 2 });
    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data!.entries.map((e) => e.name)).toEqual(["torii gate.jpg"]);
  });

  it("stays idle without a library", () => {
    const { result } = renderHook(() => useObservatoryFolder("Travel", {}, null), {
      wrapper: wrapperFor(),
    });
    expect(result.current.fetchStatus).toBe("idle");
  });

  it("all files names its library in the request and the cache key", async () => {
    const spy = vi.spyOn(observatoryApi, "allFiles");
    const { result } = renderHook(
      () => useObservatoryAll("video", { sort: "added", dir: "desc" }, 2),
      { wrapper: wrapperFor() },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(spy).toHaveBeenCalledWith("video", { sort: "added", dir: "desc" }, 2);
    expect(qk.observatory.allFiles("video", "added", "desc", 2)).toEqual([
      "observatory",
      "allFiles",
      "video",
      "added",
      "desc",
      2,
    ]);
    expect(qk.observatory.allFiles("video", "added", "desc", 2)).not.toEqual(
      qk.observatory.allFiles("video", "added", "desc", 1),
    );
    // Only the asked kind, never audio, each with the folder it sits in.
    expect(result.current.data!.every((e) => e.kind === "video")).toBe(true);
    expect(result.current.data!.map((e) => e.folder)).toContain("Recipes");
    expect(result.current.data!.some((e) => e.folderName === "Kitchen")).toBe(true);
  });

  it("does not read all files until a library is chosen", () => {
    const { result } = renderHook(
      () => useObservatoryAll(undefined, { sort: "name", dir: "asc" }, null),
      { wrapper: wrapperFor() },
    );
    expect(result.current.fetchStatus).toBe("idle");
  });
});

describe("useSubtitleTracks", () => {
  it("gives the player the subtitles beside a video", async () => {
    const { result } = renderHook(() => useSubtitleTracks("Travel/clip.mp4", 1), {
      wrapper: wrapperFor(),
    });
    expect(result.current).toEqual([]);
    await waitFor(() => expect(result.current).toHaveLength(1));
    expect(result.current[0]).toMatchObject({
      lang: "en",
      label: "English",
      hearing_impaired: false,
    });
  });

  it("is empty for a video with none", async () => {
    const { result } = renderHook(() => useSubtitleTracks("Travel/none.mp4", 1), {
      wrapper: wrapperFor(),
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current).toEqual([]);
  });
});
