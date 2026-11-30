// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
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
  return renderHook(() => useAllFilesView(), { wrapper });
}

describe("useAllFilesView", () => {
  it("shows video and image only, newest added first by default", async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.all.isSuccess).toBe(true));
    const entries = result.current.entries;
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.every((e) => e.kind === "video" || e.kind === "image")).toBe(true);
    expect(result.current.sort).toBe("added");
    expect(result.current.sortDir).toBe("desc");
    const values = entries.map((e) => e.addedAt ?? e.mtime);
    expect(values).toEqual([...values].sort((a, b) => b - a));
  });

  it("Favorites keeps the chosen sort and the kind switch", async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.all.isSuccess).toBe(true));
    act(() => result.current.setKind("video"));
    await waitFor(() =>
      expect(result.current.all.data!.every((e) => e.kind === "video")).toBe(true),
    );
    act(() => result.current.setSort("size"));
    act(() => result.current.setBrowse("favorites"));
    await waitFor(() => {
      const list = result.current.entries;
      expect(list.length).toBeGreaterThan(0);
      expect(list.every((e) => e.favorite && e.kind === "video")).toBe(true);
      const sizes = list.map((e) => e.size);
      expect(sizes).toEqual([...sizes].sort((a, b) => b - a));
    });
    expect(result.current.sort).toBe("size");
    expect(result.current.sortDir).toBe("desc");
  });

  it("the quick box and the conditions narrow the list", async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.all.isSuccess).toBe(true));
    act(() => result.current.setSearch("kyoto"));
    expect(result.current.entries.map((e) => e.name)).toEqual(["Kyoto rain.mp4"]);
    act(() => result.current.setSearch(""));
    act(() => {
      result.current.builder.addClause("size");
    });
    await waitFor(() => expect(result.current.entries.length).toBeGreaterThan(0));
    expect(result.current.entries.every((e) => e.size > 50 * 1024 * 1024)).toBe(true);
    expect(result.current.entries.length).toBeLessThan(result.current.all.data!.length);
    expect(result.current.filtering).toBe(true);
  });

  it("reads each library's own files, never audio", async () => {
    const { result } = setup("/observatory?root=2");
    await waitFor(() => expect(result.current.all.isSuccess).toBe(true));
    expect(result.current.rootId).toBe(2);
    const names = result.current.entries.map((e) => e.name);
    expect(names).toContain("pasta.jpg");
    expect(names).not.toContain("IMG_0001.jpg");
    expect(result.current.entries.some((e) => e.kind === "audio")).toBe(false);
  });
});
