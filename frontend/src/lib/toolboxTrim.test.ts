import { describe, expect, it } from "vitest";
import { tooShortPick, trimmedLength } from "./toolboxTrim";

describe("trimmedLength", () => {
  it("is what stays after both ends are cut", () => {
    expect(trimmedLength(1451, 30, 0)).toBe(1421);
    expect(trimmedLength(100, 10, 5)).toBe(85);
  });

  it("says when nothing would be left", () => {
    expect(trimmedLength(20, 30, 0)).toBe("too-short");
    expect(trimmedLength(30, 20, 10)).toBe("too-short");
  });

  it("says nothing of a file whose length is unknown", () => {
    expect(trimmedLength(null, 30, 0)).toBeNull();
    expect(trimmedLength(0, 30, 0)).toBeNull();
  });
});

describe("tooShortPick", () => {
  const files = [
    { id: 1, duration: 20 },
    { id: 2, duration: null },
    { id: 3, duration: 100 },
  ];

  it("counts only the files known to be too short", () => {
    const pick = tooShortPick(files, 30, 0);
    expect(pick?.count).toBe(1);
    expect([...pick!.ids]).toEqual([1]);
  });

  it("is nothing when every file is long enough", () => {
    expect(tooShortPick(files, 5, 0)).toBeNull();
  });
});
