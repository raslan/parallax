import { describe, expect, it } from "vitest";
import { FOLDER_GAP, folderColumnCount, GRID_SIZES, type GridSize } from "./observatoryGrid";

const SIZES = Object.keys(GRID_SIZES) as GridSize[];

describe("folderColumnCount", () => {
  it("never makes a folder card taller than the photo rows of the same size", () => {
    for (const size of SIZES) {
      for (let width = 280; width <= 1504; width += 8) {
        const columns = folderColumnCount(size, width);
        const card = (width - FOLDER_GAP * (columns - 1)) / columns;
        expect(card * 0.75).toBeLessThanOrEqual(GRID_SIZES[size].rowHeight);
      }
    }
  });

  it("takes the count a full row of 4:3 photos would", () => {
    expect(SIZES.map((size) => folderColumnCount(size, 1504))).toEqual([6, 5, 4, 3]);
  });

  it("keeps two small cards in a row on a phone and one of the biggest", () => {
    for (const width of [280, 343, 375]) expect(folderColumnCount("s", width)).toBe(2);
    expect(folderColumnCount("xl", 343)).toBe(1);
  });

  it("has a column before the grid has been measured", () => {
    expect(folderColumnCount("s", 0)).toBe(1);
  });
});
