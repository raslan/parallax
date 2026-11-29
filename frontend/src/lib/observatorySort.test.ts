import { describe, expect, it } from "vitest";
import { defaultSortDir, SORT_OPTIONS } from "./observatorySort";

describe("observatorySort", () => {
  it("offers the same keys as Parallax's file pages, in the same order", () => {
    expect(SORT_OPTIONS.map((o) => o.value)).toEqual([
      "name",
      "extension",
      "size",
      "duration",
      "bitrate",
      "date",
      "added",
      "modified",
    ]);
  });

  it("names the three dates for what they mean", () => {
    const label = (key: string) => SORT_OPTIONS.find((o) => o.value === key)!.label;
    expect(label("date")).toBe("Content date");
    expect(label("added")).toBe("Added to library");
    expect(label("modified")).toBe("Date modified");
  });

  it("starts names and extensions A to Z, and everything else largest, newest or longest first", () => {
    expect(defaultSortDir("name")).toBe("asc");
    expect(defaultSortDir("extension")).toBe("asc");
    for (const key of ["size", "duration", "bitrate", "date", "added", "modified"] as const) {
      expect(defaultSortDir(key)).toBe("desc");
    }
  });
});
