import { describe, expect, it } from "vitest";
import { folderColumnCount } from "./observatoryGrid";

describe("folderColumnCount", () => {
  it("keeps two small cards in a row however narrow the screen is", () => {
    for (const width of [280, 343, 375, 399.5]) expect(folderColumnCount("s", width)).toBe(2);
    expect(folderColumnCount("s", 812)).toBe(3);
  });

  it("lets the bigger sizes take the whole of a narrow screen", () => {
    expect(folderColumnCount("m", 343)).toBe(1);
    expect(folderColumnCount("xl", 343)).toBe(1);
  });

  it("fits as many cards as their width and the gap allow", () => {
    expect(folderColumnCount("m", 695)).toBe(1);
    expect(folderColumnCount("m", 696)).toBe(2);
    expect(folderColumnCount("xl", 1504)).toBe(2);
  });

  it("has a column before the grid has been measured", () => {
    expect(folderColumnCount("s", 0)).toBe(1);
  });
});
