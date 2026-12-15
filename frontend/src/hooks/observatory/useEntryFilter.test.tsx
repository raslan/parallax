// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { audioEntryFields } from "@/lib/observatoryFields";
import type { ObsEntry, ObsFolder } from "@/types/observatory";
import { useEntryFilter } from "./useEntryFilter";

const rec = (name: string, size = 1024 * 1024): ObsEntry => ({
  relPath: `Audio/${name}`,
  name,
  kind: "audio",
  size,
  mtime: 0,
  width: null,
  height: null,
  duration: 60,
  orientation: null,
  takenAt: null,
  missing: false,
  favorite: false,
  row: {
    id: 1,
    kind: "audio",
    library_id: 1,
    rel_path: `Audio/${name}`,
    name,
    size,
    duration: 60,
    has_thumbnail: false,
    has: [],
    missing: [],
  },
});

describe("useEntryFilter", () => {
  it("passes everything with no quick text and no conditions", () => {
    const { result } = renderHook(() => useEntryFilter(audioEntryFields, "a"));
    expect(result.current.matches(rec("anything.mp3"))).toBe(true);
    expect(result.current.active).toBe(false);
  });

  it("the quick text narrows by name", () => {
    const { result } = renderHook(() => useEntryFilter(audioEntryFields, "a"));
    act(() => result.current.setQuickText("rain"));
    expect(result.current.quickText).toBe("rain");
    expect(result.current.matches(rec("rain on tin roof.flac"))).toBe(true);
    expect(result.current.matches(rec("forest.wav"))).toBe(false);
    expect(result.current.active).toBe(true);
  });

  it("the quick text and the filter conditions both have to match", () => {
    const { result } = renderHook(() => useEntryFilter(audioEntryFields, "a"));
    act(() => result.current.setQuickText("rain"));
    act(() => {
      const id = result.current.builder.addClause("size");
      expect(id).not.toBeNull();
    });
    const big = rec("rain big.flac", 900 * 1024 * 1024);
    const small = rec("rain small.flac", 1024);
    const results = [result.current.matches(big), result.current.matches(small)];
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(result.current.active).toBe(true);
  });

  it("forgets the quick text when the folder changes", () => {
    const { result, rerender } = renderHook(({ k }) => useEntryFilter(audioEntryFields, k), {
      initialProps: { k: "Audio/A" },
    });
    act(() => result.current.setQuickText("rain"));
    rerender({ k: "Audio/B" });
    expect(result.current.quickText).toBe("");
    expect(result.current.matches(rec("forest.wav"))).toBe(true);
  });

  it("the quick text also narrows folders, by their shown name (a name you gave wins)", () => {
    const folder = (name: string, alias: string | null = null): ObsFolder => ({
      relPath: `Audio/${name}`,
      name,
      alias,
      cover: null,
      coverPicked: false,
      color: null,
      counts: { video: 0, image: 0, audio: 1, folders: 0 },
      inside: { video: 0, image: 0, audio: 1 },
    });
    const { result } = renderHook(() => useEntryFilter(audioEntryFields, "a"));
    act(() => result.current.setQuickText("birds"));
    expect(result.current.folderMatches(folder("Field recordings", "Birds of the marsh"))).toBe(
      true,
    );
    expect(result.current.folderMatches(folder("Field recordings"))).toBe(false);
    act(() => result.current.setQuickText(""));
    act(() => {
      result.current.builder.addClause("size");
    });
    expect(result.current.folderMatches(folder("Field recordings"))).toBe(true);
  });
});
