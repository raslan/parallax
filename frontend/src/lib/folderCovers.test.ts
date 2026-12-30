import { describe, expect, it } from "vitest";
import { folderCovers } from "@/lib/folderCovers";
import type { CatalogueRow } from "@/types/catalogue";

let id = 0;
const row = (rel_path: string, has_thumbnail = true, kind: CatalogueRow["kind"] = "video") =>
  ({
    id: ++id,
    kind,
    library_id: 1,
    rel_path,
    name: rel_path,
    has_thumbnail,
    has: [],
    missing: [],
  }) as CatalogueRow;
const picked = (rows: CatalogueRow[], folder: string) =>
  Object.fromEntries([...folderCovers(rows, folder)].map(([k, r]) => [k, r.rel_path]));

describe("folderCovers", () => {
  it("picks the first file by path, whatever order they come in", () => {
    const rows = [row("a/z.mp4"), row("a/b/c.mp4"), row("d/1.mp4"), row("top.mp4")];
    expect(picked(rows, "")).toEqual({ a: "a/b/c.mp4", d: "d/1.mp4" });
    expect(picked([...rows].reverse(), "")).toEqual({ a: "a/b/c.mp4", d: "d/1.mp4" });
    expect(picked(rows, "a")).toEqual({ "a/b": "a/b/c.mp4" });
  });

  it("skips files without a thumbnail while another has one", () => {
    expect(picked([row("a/1.mp4", false), row("a/2.mp4")], "")).toEqual({ a: "a/2.mp4" });
    expect(picked([row("a/2.mp4", false), row("a/1.mp4", false)], "")).toEqual({ a: "a/1.mp4" });
  });

  it("does not mistake a folder whose name starts the same", () => {
    expect(picked([row("ab/x/1.mp4")], "a")).toEqual({});
  });

  it("gives audio no picture", () => {
    expect(picked([row("a/1.mp3", true, "audio")], "")).toEqual({});
  });
});
