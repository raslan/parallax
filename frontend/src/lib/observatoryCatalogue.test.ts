import { describe, expect, it } from "vitest";
import type { CatalogueKind, CatalogueRow } from "@/types/catalogue";
import type { ObsUserData } from "@/types/observatory";
import {
  allFiles,
  buildLibrary,
  favoriteEntries,
  favoriteFolders,
  folderView,
  search,
} from "./observatoryCatalogue";

let nextId = 1;
const row = (
  rel: string,
  kind: CatalogueKind,
  extra: Partial<CatalogueRow> = {},
): CatalogueRow => ({
  id: nextId++,
  kind,
  library_id: 1,
  rel_path: rel,
  name: rel.slice(rel.lastIndexOf("/") + 1),
  size: 100,
  mtime: 1000,
  has_thumbnail: true,
  has: [],
  missing: [],
  ...extra,
});

const NONE: ObsUserData = { favorites: [], aliases: [], covers: [] };

const ROWS = [
  row("a/IMG_2.jpg", "image", { taken_at: 50 }),
  row("a/IMG_10.jpg", "image", { taken_at: 30, live_clip: "a/IMG_10.mov" }),
  row("a/IMG_10.mov", "video"),
  row("a/b/clip.mp4", "video", { taken_at: 90, duration: 10, size: 5000 }),
  row("Café/menu.jpg", "image", { taken_at: 10 }),
  row("top.jpg", "image", { taken_at: 70 }),
  row("sound.mp3", "audio", { duration: 30 }),
];

describe("folderView", () => {
  const lib = buildLibrary(ROWS, NONE);

  it("lists a folder's files naturally ordered, its subfolders A to Z, and counts the rest", () => {
    const view = folderView(lib, "a", {})!;
    expect(view.entries.map((e) => e.name)).toEqual(["IMG_2.jpg", "IMG_10.jpg"]);
    expect(view.subfolders.map((f) => f.relPath)).toEqual(["a/b"]);
    expect(view.folder.inside).toEqual({ video: 1, image: 2, audio: 0 });
    expect(view.breadcrumbs.map((c) => c.relPath)).toEqual(["", "a"]);
  });

  it("hides a Live Photo's clip and offers it through the photo", () => {
    const view = folderView(lib, "a", {})!;
    expect(view.entries.some((e) => e.name === "IMG_10.mov")).toBe(false);
    expect(view.entries.find((e) => e.name === "IMG_10.jpg")?.liveClip).toBe("a/IMG_10.mov");
    expect(view.folder.counts.video).toBe(0);
  });

  it("is null for a folder nothing is in, and the top is always there", () => {
    expect(folderView(lib, "nope", {})).toBeNull();
    expect(folderView(buildLibrary([], NONE), "", {})!.entries).toEqual([]);
  });

  it("sorts by size largest first, and a file with no value stays last", () => {
    const view = folderView(lib, "", { sort: "duration" })!;
    expect(view.entries.map((e) => e.name)).toEqual(["sound.mp3", "top.jpg"]);
    expect(folderView(lib, "a/b", { sort: "size", dir: "asc" })!.entries).toHaveLength(1);
  });

  it("filters by kind", () => {
    expect(folderView(lib, "", { kind: "audio" })!.entries.map((e) => e.name)).toEqual([
      "sound.mp3",
    ]);
  });

  it("covers a folder with its newest photo or video, or with the one you picked", () => {
    expect(folderView(lib, "a", {})!.folder.cover).toBe("a/b/clip.mp4");
    const picked = buildLibrary(ROWS, {
      ...NONE,
      covers: [{ folder: "a", path: "a/IMG_2.jpg", color: "#112233" }],
    });
    const folder = folderView(picked, "a", {})!.folder;
    expect(folder).toMatchObject({ cover: "a/IMG_2.jpg", coverPicked: true, color: "#112233" });
  });

  it("shows your name for a folder in the crumbs and cards", () => {
    const named = buildLibrary(ROWS, { ...NONE, aliases: [{ folder: "a/b", name: "Bee" }] });
    const view = folderView(named, "a/b", {})!;
    expect(view.breadcrumbs.at(-1)?.name).toBe("Bee");
    expect(folderView(named, "a", {})!.subfolders[0]?.alias).toBe("Bee");
  });
});

describe("allFiles", () => {
  const lib = buildLibrary(ROWS, {
    ...NONE,
    aliases: [{ folder: "a", name: "Alpha" }],
    favorites: [{ path: "top.jpg", createdAt: "" }],
  });

  it("lists photos and videos only, newest first, naming each folder", () => {
    const list = allFiles(lib, undefined, { sort: "date", dir: "desc" });
    expect(list.map((e) => e.name)).toEqual([
      "clip.mp4",
      "top.jpg",
      "IMG_2.jpg",
      "IMG_10.jpg",
      "menu.jpg",
    ]);
    expect(list.find((e) => e.name === "IMG_2.jpg")?.folderName).toBe("Alpha");
    expect(list.find((e) => e.name === "top.jpg")).toMatchObject({
      folderName: "Library",
      favorite: true,
    });
  });

  it("narrows by kind and to a start folder", () => {
    expect(allFiles(lib, "video", { sort: "name" }).map((e) => e.name)).toEqual(["clip.mp4"]);
    expect(
      allFiles(lib, undefined, { sort: "name" }, "a").every((e) => e.relPath.startsWith("a/")),
    ).toBe(true);
  });
});

describe("favorites first", () => {
  const rows = [
    row("a.mp4", "video", { size: 1, duration: 5 }),
    row("b.jpg", "image", { size: 2 }),
    row("c.mp4", "video", { size: 3, duration: 9 }),
    row("d.jpg", "image", { size: 4 }),
    row("Zed/x.jpg", "image"),
    row("Alpha/y.jpg", "image"),
  ];
  const lib = buildLibrary(rows, {
    ...NONE,
    favorites: ["b.jpg", "c.mp4", "Zed/x.jpg"].map((path) => ({ path, createdAt: "" })),
  });
  const names = (list: { name: string }[]) => list.map((e) => e.name);

  it("puts starred files first, each group in the chosen sort and direction", () => {
    const sorted = (dir: "asc" | "desc") =>
      names(folderView(lib, "", { sort: "size", dir, favoritesFirst: true })!.entries);
    expect(sorted("asc")).toEqual(["b.jpg", "c.mp4", "a.mp4", "d.jpg"]);
    expect(sorted("desc")).toEqual(["c.mp4", "b.jpg", "d.jpg", "a.mp4"]);
    expect(names(allFiles(lib, undefined, { sort: "name", favoritesFirst: true }))).toEqual([
      "b.jpg",
      "c.mp4",
      "x.jpg",
      "a.mp4",
      "d.jpg",
      "y.jpg",
    ]);
  });

  it("keeps a starred file with no value for the key ahead of the unstarred ones", () => {
    const view = folderView(lib, "", { sort: "duration", dir: "desc", favoritesFirst: true })!;
    expect(names(view.entries)).toEqual(["c.mp4", "b.jpg", "a.mp4", "d.jpg"]);
  });

  it("leaves folders A to Z", () => {
    const view = folderView(lib, "", { favoritesFirst: true })!;
    expect(view.subfolders.map((f) => f.name)).toEqual(["Alpha", "Zed"]);
  });
});

describe("search", () => {
  const lib = buildLibrary(ROWS, { ...NONE, aliases: [{ folder: "a/b", name: "Holiday" }] });

  it("finds files by kind, ignoring case and accents, best match first", () => {
    expect(search(lib, "CAFE").folders.map((f) => f.relPath)).toEqual(["Café"]);
    expect(search(lib, "img").image.map((e) => e.name)).toEqual(["IMG_10.jpg", "IMG_2.jpg"]);
    expect(search(lib, "clip").video.map((e) => e.name)).toEqual(["clip.mp4"]);
    expect(search(lib, "sound").audio).toHaveLength(1);
  });

  it("finds a folder by the name you gave it, and nothing for an empty query", () => {
    expect(search(lib, "holi").folders.map((f) => f.relPath)).toEqual(["a/b"]);
    expect(search(lib, "  ").image).toEqual([]);
  });
});

describe("favorites", () => {
  const data: ObsUserData = {
    ...NONE,
    favorites: [
      { path: "top.jpg", createdAt: "2" },
      { path: "gone/old.jpg", createdAt: "1" },
      { path: "a/IMG_10.mov", createdAt: "0" },
    ],
  };
  const lib = buildLibrary(ROWS, data);

  it("keeps the order you starred in, shows a gone file dimmed and skips a paired clip", () => {
    const list = favoriteEntries(lib, data);
    expect(list.map((e) => e.relPath)).toEqual(["top.jpg", "gone/old.jpg"]);
    expect(list[1]).toMatchObject({ missing: true, favorite: true, kind: "image" });
  });

  it("names the folders that hold them", () => {
    const folders = favoriteFolders(lib, favoriteEntries(lib, data));
    expect(folders.map((f) => f.relPath)).toEqual(["", "gone"]);
  });
});
