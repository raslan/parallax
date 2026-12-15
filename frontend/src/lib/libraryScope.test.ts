import { describe, expect, it } from "vitest";
import { folderView } from "@/lib/libraryScope";
import { countUnmeasured } from "@/lib/unmeasured";
import type { CatalogueKind, CatalogueRow, Measurement } from "@/types/catalogue";

let nextId = 1;
function row(rel_path: string, kind: CatalogueKind = "video", size = 10): CatalogueRow {
  return {
    id: nextId++,
    kind,
    library_id: 1,
    rel_path,
    name: rel_path.split("/").pop() ?? rel_path,
    size,
    has_thumbnail: false,
    has: [],
    missing: [],
  };
}

const ROWS = [
  row("top.mp4"),
  row("a/one.mp4"),
  row("a/two.mp4", "image"),
  row("a/b/deep.mp4", "audio", 5),
  row("a/b/c/deeper.mp4"),
  row("z/other.mp4"),
];
const names = (rows: CatalogueRow[]) => rows.map((r) => r.rel_path);

describe("folderView totals", () => {
  it("counts everything below in total and only own files in direct, in every scope", () => {
    for (const scope of ["folder", "recurse"] as const) {
      const view = folderView(ROWS, "a", scope);
      expect(view.total.files).toBe(4);
      expect(view.direct.files).toBe(2);
    }
    expect(folderView(ROWS, "a", "all").total.files).toBe(ROWS.length);
  });
});

describe("folderView", () => {
  it("All lists every row and no folder cards", () => {
    const view = folderView(ROWS, "a", "all");
    expect(view.files).toHaveLength(ROWS.length);
    expect(view.folders).toEqual([]);
  });

  it("Folder lists only the direct files and cards for the subfolders", () => {
    const view = folderView(ROWS, "", "folder");
    expect(names(view.files)).toEqual(["top.mp4"]);
    expect(view.folders.map((f) => f.path)).toEqual(["a", "z"]);
    const sub = folderView(ROWS, "a", "folder");
    expect(names(sub.files)).toEqual(["a/one.mp4", "a/two.mp4"]);
    expect(sub.folders.map((f) => f.path)).toEqual(["a/b"]);
  });

  it("Recurse lists the folder and everything below it", () => {
    const view = folderView(ROWS, "a", "recurse");
    expect(names(view.files)).toEqual([
      "a/one.mp4",
      "a/two.mp4",
      "a/b/deep.mp4",
      "a/b/c/deeper.mp4",
    ]);
    expect(view.folders.map((f) => f.name)).toEqual(["b"]);
  });

  it("counts direct and total files per kind and bytes on each card", () => {
    const a = folderView(ROWS, "", "folder").folders.find((f) => f.path === "a");
    expect(a?.total).toEqual({ files: 4, videos: 2, images: 1, audio: 1, other: 0, bytes: 35 });
    expect(a?.direct).toEqual({ files: 2, videos: 1, images: 1, audio: 0, other: 0, bytes: 20 });
  });

  it("returns nothing for an empty or unknown folder", () => {
    for (const view of [folderView(ROWS, "nope", "recurse"), folderView([], "", "folder")]) {
      expect(view.folders).toEqual([]);
      expect(view.files).toEqual([]);
      expect(view.total.files).toBe(0);
    }
  });

  it("does not treat a name prefix as the folder", () => {
    const rows = [row("a/x.mp4"), row("ab/y.mp4")];
    expect(names(folderView(rows, "a", "recurse").files)).toEqual(["a/x.mp4"]);
  });

  it("ignores leading and trailing slashes on the folder", () => {
    expect(names(folderView(ROWS, "/a/b/", "folder").files)).toEqual(["a/b/deep.mp4"]);
  });

  it("matches NFC rows with a decomposed folder name", () => {
    const rows = [row("café/x.mp4")];
    expect(folderView(rows, "café", "folder").files).toHaveLength(1);
  });
});

describe("countUnmeasured", () => {
  function measured(missing: Measurement[], kind: CatalogueKind = "video"): CatalogueRow {
    return { ...row("x.mp4", kind), missing };
  }

  it("counts only rows that lack the measurement", () => {
    const rows = [measured(["phash"]), measured([]), measured(["phash", "byte_hash"])];
    expect(countUnmeasured(rows, "phash")).toBe(2);
    expect(countUnmeasured(rows, "byte_hash")).toBe(1);
  });

  it("does not count a kind without the measurement", () => {
    const rows = [measured(["fingerprint"], "audio"), measured(["phash"], "image")];
    expect(countUnmeasured(rows, "byte_hash")).toBe(0);
    expect(countUnmeasured(rows, "fingerprint")).toBe(1);
  });

  it("is zero for no rows", () => {
    expect(countUnmeasured([], "phash")).toBe(0);
  });
});
