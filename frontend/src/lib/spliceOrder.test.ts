import { describe, expect, it } from "vitest";
import { VIDEO_SORTS } from "@/lib/fileSort";
import type { VideoFile } from "@/types/file";
import { defaultOutputName, firstSortDir, moveFile, sortOrder, syncOrder } from "./spliceOrder";

const f = (id: number, filename: string, duration = 10, file_date: number | null = null) =>
  ({ id, filename, duration, file_date }) as VideoFile;
const byId = (...files: VideoFile[]) => new Map(files.map((x) => [x.id, x]));

describe("sortOrder", () => {
  const m = byId(f(1, "b.mp4", 30, 5), f(2, "a.mp4", 10, 9), f(3, "c.mp4", 20, null));
  it("sorts by any of the library pages' sorts, in either direction", () => {
    expect(sortOrder([1, 2, 3], m, "name", "asc")).toEqual([2, 1, 3]);
    expect(sortOrder([1, 2, 3], m, "name", "desc")).toEqual([3, 1, 2]);
    expect(sortOrder([1, 2, 3], m, "duration", "asc")).toEqual([2, 3, 1]);
    const sized = byId({ ...f(1, "a.mp4"), size: 9 }, { ...f(2, "b.mp4"), size: 4 });
    expect(sortOrder([1, 2], sized, "size", "asc")).toEqual([2, 1]);
  });
  it("puts a file with no value last either way, as those pages do", () => {
    expect(sortOrder([3, 2, 1], m, "date", "asc")).toEqual([1, 2, 3]);
    expect(sortOrder([3, 2, 1], m, "date", "desc")).toEqual([2, 1, 3]);
  });
  it("loses no id whose file is not known yet", () => {
    expect(sortOrder([9, 1, 2], m, "name", "asc")).toEqual([2, 1, 9]);
  });
});

describe("firstSortDir", () => {
  it("starts the dates oldest first and the rest as the library pages do", () => {
    const up = VIDEO_SORTS.filter((s) => firstSortDir(s.value) === "asc").map((s) => s.value);
    expect(up).toEqual(["name", "extension", "codec", "date", "added", "modified"]);
  });
});

describe("syncOrder", () => {
  const m = byId(f(1, "a.mp4"), f(2, "b.mp4"), f(3, "c10.mp4"), f(4, "c2.mp4"));
  it("keeps existing order, drops deselected, appends new naturally sorted", () => {
    expect(syncOrder([2, 1], new Set([1, 2, 3, 4]), m)).toEqual([2, 1, 4, 3]);
    expect(syncOrder([2, 1, 4], new Set([1, 4]), m)).toEqual([1, 4]);
    expect(syncOrder([], new Set([3, 1]), m)).toEqual([1, 3]);
  });
});

describe("defaultOutputName", () => {
  it("uses the longest common prefix trimmed of separators", () => {
    expect(defaultOutputName([f(1, "Trip - Day 1.mp4"), f(2, "Trip - Day 2.mp4")])).toBe(
      "Trip - Day",
    );
  });
  it("falls back to first name + (merged)", () => {
    expect(defaultOutputName([f(1, "alpha.mp4"), f(2, "beta.mp4")])).toBe("alpha (merged)");
  });
});

describe("moveFile", () => {
  const m = byId(f(1, "a.mp4"), f(2, "b.mp4"), f(3, "c.mp4"));
  it("moves a file to where another is, without mutating", () => {
    const a = [1, 2, 3];
    expect(moveFile(a, m, 1, { file: 3 })).toEqual([2, 3, 1]);
    expect(a).toEqual([1, 2, 3]);
  });
  it("moves a file to a place, or by one", () => {
    expect(moveFile([1, 2, 3], m, 3, { place: 1 })).toEqual([3, 1, 2]);
    expect(moveFile([1, 2, 3], m, 1, { by: 1 })).toEqual([2, 1, 3]);
    expect(moveFile([1, 2, 3], m, 3, { by: -1 })).toEqual([1, 3, 2]);
  });
  it("counts places among the files the list shows", () => {
    expect(moveFile([9, 1, 2, 3], m, 3, { place: 1 })).toEqual([9, 3, 1, 2]);
    expect(moveFile([1, 9, 2, 3], m, 1, { by: 1 })).toEqual([9, 2, 1, 3]);
  });
  it("stays put with nowhere to go", () => {
    expect(moveFile([1, 2, 3], m, 9, { file: 2 })).toEqual([1, 2, 3]);
    expect(moveFile([1, 2, 3], m, 1, { file: 9 })).toEqual([1, 2, 3]);
    expect(moveFile([1, 2, 3], m, 1, { by: -1 })).toEqual([1, 2, 3]);
    expect(moveFile([1, 2, 3], m, 1, { place: 4 })).toEqual([1, 2, 3]);
  });
});
