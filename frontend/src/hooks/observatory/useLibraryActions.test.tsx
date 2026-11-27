// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { observatoryApi } from "@/lib/api";
import { mockObservatoryApi } from "@/test/mockObservatoryApi";
import { observatoryWrapper } from "@/test/observatoryWrapper";
import { useCurrentRoot } from "./useCurrentRoot";
import { useLibraryActions } from "./useLibraryActions";

mockObservatoryApi();

const KEY = "parallax-observatory-root";

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function setup(url = "/observatory/settings") {
  const { wrapper } = observatoryWrapper(url);
  const hook = renderHook(() => ({ actions: useLibraryActions(), cur: useCurrentRoot() }), {
    wrapper,
  });
  await waitFor(() => expect(hook.result.current.cur.isLoading).toBe(false));
  return hook;
}

describe("useLibraryActions", () => {
  it("add returns the new library, which the list then shows", async () => {
    const { result } = await setup();
    let added: Awaited<ReturnType<typeof result.current.actions.add>> | undefined;
    await act(async () => {
      added = await result.current.actions.add("/media/new");
    });
    expect(added).toMatchObject({ path: "/media/new", jobId: 1 });
    await waitFor(() =>
      expect(result.current.cur.roots.map((r) => r.path)).toContain("/media/new"),
    );
  });

  it("removing the current library makes the first remaining one current", async () => {
    localStorage.setItem(KEY, "1");
    const { result } = await setup();
    expect(result.current.cur.rootId).toBe(1);
    await act(async () => {
      await result.current.actions.remove(1, true);
    });
    await waitFor(() => expect(result.current.cur.rootId).toBe(2));
    expect(localStorage.getItem(KEY)).toBe("2");
    expect(result.current.cur.notice).toBeNull();
  });

  it("removing the only library forgets the saved choice, so a new one shows no stale notice", async () => {
    localStorage.setItem(KEY, "2");
    const { result } = await setup();
    await act(async () => {
      await result.current.actions.remove(1, false);
    });
    await waitFor(() => expect(result.current.cur.roots).toHaveLength(1));
    await act(async () => {
      await result.current.actions.remove(2, false);
    });
    await waitFor(() => expect(result.current.cur.roots).toHaveLength(0));
    expect(localStorage.getItem(KEY)).toBeNull();
    await act(async () => {
      await result.current.actions.add("/media/new");
    });
    await waitFor(() => expect(result.current.cur.rootId).not.toBeNull());
    expect(result.current.cur.notice).toBeNull();
  });

  it("removeAll forgets the saved choice", async () => {
    localStorage.setItem(KEY, "1");
    const { result } = await setup();
    await act(async () => {
      await result.current.actions.removeAll(true);
    });
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("removing another library leaves the current one alone", async () => {
    localStorage.setItem(KEY, "1");
    const { result } = await setup();
    await act(async () => {
      await result.current.actions.remove(2, false);
    });
    await waitFor(() => expect(result.current.cur.roots).toHaveLength(1));
    expect(result.current.cur.rootId).toBe(1);
  });

  it("a kept removal shows in the removed list, restore brings it back", async () => {
    const { result } = await setup();
    await act(async () => {
      await result.current.actions.remove(2, true);
    });
    expect((await observatoryApi.removedRoots()).map((r) => r.id)).toContain(2);
    await act(async () => {
      await result.current.actions.restore(2);
    });
    await waitFor(() => expect(result.current.cur.roots.map((r) => r.id)).toContain(2));
  });

  it("rescan starts a scan of the named library", async () => {
    const { result } = await setup();
    const spy = vi.spyOn(observatoryApi, "scan");
    await act(async () => {
      await result.current.actions.rescan(2);
    });
    expect(spy).toHaveBeenCalledWith(2);
  });

  it("removeAll, deleteForGood, setAudioStart and clearCache call the API", async () => {
    const { result } = await setup();
    const spyAll = vi.spyOn(observatoryApi, "removeAllRoots");
    const spyData = vi.spyOn(observatoryApi, "deleteRootData");
    const spyPatch = vi.spyOn(observatoryApi, "patchRoot");
    const spyCache = vi.spyOn(observatoryApi, "clearCache");
    await act(async () => {
      await result.current.actions.setAudioStart(2, "Talks");
      await result.current.actions.setAudioStart(2, null);
      await result.current.actions.deleteForGood(3);
      expect(await result.current.actions.clearCache()).toEqual({ removed: 0 });
      await result.current.actions.removeAll(false);
    });
    expect(spyPatch).toHaveBeenNthCalledWith(1, 2, { audioStart: "Talks" });
    expect(spyPatch).toHaveBeenNthCalledWith(2, 2, { audioStart: null });
    expect(spyData).toHaveBeenCalledWith(3);
    expect(spyCache).toHaveBeenCalled();
    expect(spyAll).toHaveBeenCalledWith(false);
  });
});
