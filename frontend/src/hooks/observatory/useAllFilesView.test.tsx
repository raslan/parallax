// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { useNavigate } from "react-router";
import { observatoryApi } from "@/lib/api";
import type { ObsAllEntry } from "@/types/observatory";
import { mockObservatoryApi } from "@/test/mockObservatoryApi";
import { observatoryWrapper } from "@/test/observatoryWrapper";
import { useAllFilesView } from "./useAllFilesView";

mockObservatoryApi();

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function setup(url = "/observatory?root=1") {
  const { wrapper } = observatoryWrapper(url);
  return renderHook(() => ({ v: useAllFilesView(), navigate: useNavigate() }), { wrapper });
}

const never = () => new Promise<ObsAllEntry[]>(() => {});

describe("useAllFilesView", () => {
  it("shows video and image only, newest added first by default", async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.v.all.isSuccess).toBe(true));
    const entries = result.current.v.entries;
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.every((e) => e.kind === "video" || e.kind === "image")).toBe(true);
    expect(result.current.v.sort).toBe("added");
    expect(result.current.v.sortDir).toBe("desc");
    const values = entries.map((e) => e.addedAt ?? e.mtime);
    expect(values).toEqual([...values].sort((a, b) => b - a));
  });

  it("Favorites keeps the chosen sort and the kind switch", async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.v.all.isSuccess).toBe(true));
    act(() => result.current.v.setKind("video"));
    await waitFor(() => {
      const kinds = (result.current.v.all.data ?? []).map((e) => e.kind);
      expect(kinds.length).toBeGreaterThan(0);
      expect(kinds.every((k) => k === "video")).toBe(true);
    });
    act(() => result.current.v.setSort("size"));
    act(() => result.current.v.setBrowse("favorites"));
    await waitFor(() => {
      const list = result.current.v.entries;
      expect(list.length).toBeGreaterThan(0);
      expect(list.every((e) => e.favorite && e.kind === "video")).toBe(true);
      const sizes = list.map((e) => e.size);
      expect(sizes).toEqual([...sizes].sort((a, b) => b - a));
    });
    expect(result.current.v.sort).toBe("size");
    expect(result.current.v.sortDir).toBe("desc");
  });

  it("the quick box and the conditions narrow the list", async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.v.all.isSuccess).toBe(true));
    act(() => result.current.v.setSearch("kyoto"));
    expect(result.current.v.entries.map((e) => e.name)).toEqual(["Kyoto rain.mp4"]);
    act(() => result.current.v.setSearch(""));
    act(() => {
      result.current.v.builder.addClause("size");
    });
    await waitFor(() => expect(result.current.v.entries.length).toBeGreaterThan(0));
    expect(result.current.v.entries.every((e) => e.size > 50 * 1024 * 1024)).toBe(true);
    expect(result.current.v.entries.length).toBeLessThan((result.current.v.all.data ?? []).length);
    expect(result.current.v.filtering).toBe(true);
  });

  it("reads each library's own files, never audio", async () => {
    const { result } = setup("/observatory?root=2");
    await waitFor(() => expect(result.current.v.all.isSuccess).toBe(true));
    expect(result.current.v.rootId).toBe(2);
    const names = result.current.v.entries.map((e) => e.name);
    expect(names).toContain("pasta.jpg");
    expect(names).not.toContain("IMG_0001.jpg");
    expect(result.current.v.entries.some((e) => e.kind === "audio")).toBe(false);
  });

  it("switching library clears the quick name box", async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.v.all.isSuccess).toBe(true));
    act(() => result.current.v.setSearch("kyoto"));
    expect(result.current.v.entries.map((e) => e.name)).toEqual(["Kyoto rain.mp4"]);
    void act(() => result.current.navigate("/observatory?root=2"));
    await waitFor(() => expect(result.current.v.rootId).toBe(2));
    expect(result.current.v.search).toBe("");
    await waitFor(() => {
      const names = result.current.v.entries.map((e) => e.name);
      expect(names).toContain("pasta.jpg");
      expect(names).not.toContain("Kyoto rain.mp4");
    });
  });

  it("a sort change keeps the grid while the new order loads", async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.v.all.isSuccess).toBe(true));
    const before = result.current.v.entries.map((e) => e.relPath);
    vi.spyOn(observatoryApi, "allFiles").mockImplementation(never);
    act(() => result.current.v.setSort("size"));
    expect(result.current.v.all.isPlaceholderData).toBe(true);
    expect(result.current.v.entries.map((e) => e.relPath)).toEqual(before);
  });

  it("a kind change starts pending instead of showing the other kind", async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.v.all.isSuccess).toBe(true));
    vi.spyOn(observatoryApi, "allFiles").mockImplementation(never);
    act(() => result.current.v.setKind("video"));
    expect(result.current.v.all.isPending).toBe(true);
    expect(result.current.v.all.data).toBeUndefined();
  });
});
