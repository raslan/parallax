import { describe, expect, it } from "vitest";
import {
  buildFolderTree,
  coverageCount,
  topmostFolders,
  videoMeasureCriteria,
} from "@/lib/coverage";
import type { CatalogueRow } from "@/types/catalogue";

function row(rel_path: string, has: boolean): CatalogueRow {
  return {
    id: 1,
    kind: "video",
    library_id: 1,
    rel_path,
    name: rel_path,
    has_thumbnail: false,
    has: has ? ["phash"] : [],
    missing: has ? [] : ["phash"],
  };
}

const rows = [row("a.mp4", true), row("x/b.mp4", false), row("x/y/c.mp4", true)];

describe("coverageCount", () => {
  it("counts the whole library, or the folders with what is below them", () => {
    expect(coverageCount(rows, "phash", [])).toEqual({ have: 2, total: 3 });
    expect(coverageCount(rows, "phash", ["x"])).toEqual({ have: 1, total: 2 });
    expect(coverageCount(rows, "phash", ["x/y", "x"])).toEqual({ have: 1, total: 2 });
  });

  it("leaves out rows of a kind that does not have the measurement", () => {
    const audio: CatalogueRow = { ...row("d.mp3", false), missing: [] };
    expect(coverageCount([audio], "phash", [])).toEqual({ have: 0, total: 0 });
  });
});

describe("topmostFolders", () => {
  it("drops a folder that sits inside another one", () => {
    expect(topmostFolders(["x/y", "x", "xy", "z"])).toEqual(["x", "xy", "z"]);
  });
});

describe("buildFolderTree", () => {
  it("nests the folders and counts files and measurements at and below each", () => {
    const tree = buildFolderTree({ video: rows });
    expect(tree).toMatchObject({ files: 3, have: 2, total: 3 });
    const x = tree.children[0]!;
    expect(x).toMatchObject({ path: "x", name: "x", files: 2, have: 1, total: 2 });
    expect(x.children[0]).toMatchObject({ path: "x/y", name: "y", files: 1, have: 1, total: 1 });
  });
});

describe("videoMeasureCriteria", () => {
  it("asks for the one measurement and compares nothing", () => {
    const hash = videoMeasureCriteria("byte_hash");
    expect([hash.use_byte_hash, hash.use_phash, hash.use_size, hash.use_audio]).toEqual([
      true,
      false,
      false,
      false,
    ]);
    expect(videoMeasureCriteria("phash").use_phash).toBe(true);
  });
});
