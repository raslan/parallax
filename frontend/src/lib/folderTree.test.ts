import { describe, expect, it } from "vitest";
import {
  ancestorsOf,
  folderMap,
  highlight,
  isInside,
  joinPath,
  matchFolders,
  visibleRows,
} from "./folderTree";

describe("paths", () => {
  it("joins below a relative top, the disk's root and a folder", () => {
    expect(joinPath("", "a")).toBe("a");
    expect(joinPath("a", "b")).toBe("a/b");
    expect(joinPath("/", "media")).toBe("/media");
    expect(joinPath("/media", "a")).toBe("/media/a");
  });

  it("lists the folders above a path, from the top", () => {
    expect(ancestorsOf("/media", "/media/a/b")).toEqual(["/media", "/media/a"]);
    expect(ancestorsOf("/", "/media/a")).toEqual(["/", "/media"]);
    expect(ancestorsOf("", "a/b")).toEqual(["", "a"]);
    expect(ancestorsOf("/media", "/media")).toEqual([]);
    expect(ancestorsOf("/media", "/media2/a")).toEqual([]);
  });

  it("tells inside from a shared prefix", () => {
    expect(isInside("/lib", "/lib/a")).toBe(true);
    expect(isInside("/lib", "/lib")).toBe(true);
    expect(isInside("/lib", "/library2")).toBe(false);
    expect(isInside("/", "/lib")).toBe(true);
    expect(isInside("", "a")).toBe(true);
  });
});

describe("visibleRows", () => {
  const folders = folderMap("", ["b", "a", "a/deep"]);

  it("shows only the top while it is closed", () => {
    expect(visibleRows("", folders, new Set())).toEqual([
      { path: "", name: "", depth: 0, open: false, leaf: false, place: 1, count: 1 },
    ]);
  });

  it("puts open folders' children below them", () => {
    expect(visibleRows("", folders, new Set(["", "a"]))).toEqual([
      { path: "", name: "", depth: 0, open: true, leaf: false, place: 1, count: 1 },
      { path: "a", name: "a", depth: 1, open: true, leaf: false, place: 1, count: 2 },
      { path: "a/deep", name: "deep", depth: 2, open: false, leaf: true, place: 1, count: 1 },
      { path: "b", name: "b", depth: 1, open: false, leaf: true, place: 2, count: 2 },
    ]);
  });

  it("does not call a folder empty before it is loaded", () => {
    const rows = visibleRows("/m", new Map([["/m", ["x"]]]), new Set(["/m"]));
    expect(rows[1]).toMatchObject({ path: "/m/x", leaf: false });
  });

  it("sorts names as people read them", () => {
    const names = visibleRows("", folderMap("", ["b", "Part 10", "part 2", "a"]), new Set([""]));
    expect(names.slice(1).map((r) => r.name)).toEqual(["a", "b", "part 2", "Part 10"]);
  });
});

describe("matchFolders", () => {
  const paths = ["Talks", "Talks/2024", "Talks/2025", "Field notes", "Field notes/2024"];

  it("finds a name at any depth", () => {
    expect(matchFolders("", paths, "2024")).toEqual(["Field notes/2024", "Talks/2024"]);
  });

  it("wants every word in the path and one in the folder's own name", () => {
    expect(matchFolders("", paths, "talks 2024")).toEqual(["Talks/2024"]);
    expect(matchFolders("", paths, "talks/2024")).toEqual(["Talks/2024"]);
    expect(matchFolders("", paths, "talks")).toEqual(["Talks"]);
  });

  it("matches accents however they are stored, and returns the stored spelling", () => {
    expect(matchFolders("", ["Cafe\u0301"], "caf\u00e9")).toEqual(["Cafe\u0301"]);
  });

  it("puts exact names first, then names starting with it, then shallower ones", () => {
    const list = ["x/my cut", "cuts", "a/b/cut", "my cut"];
    expect(matchFolders("", list, "cut")).toEqual(["a/b/cut", "cuts", "my cut", "x/my cut"]);
  });

  it("ignores the path above the top", () => {
    expect(matchFolders("/media/talks", ["/media/talks/2024"], "talks 2024")).toEqual([]);
  });

  it("finds nothing for a blank search", () => {
    expect(matchFolders("", paths, "  ")).toEqual([]);
  });
});

describe("highlight", () => {
  it("marks the matched part", () => {
    expect(highlight("Talks 2024", "2024")).toEqual([
      { text: "Talks ", hit: false },
      { text: "2024", hit: true },
    ]);
  });

  it("keeps a decomposed name whole", () => {
    const parts = highlight("Cafe\u0301 x", "caf\u00e9");
    expect(parts).toEqual([
      { text: "Cafe\u0301", hit: true },
      { text: " x", hit: false },
    ]);
  });
});
