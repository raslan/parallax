import { describe, expect, it } from "vitest";
import { searchVideoItems, sortVideoItems, toVideoItem } from "@/lib/videoRows";
import type { CatalogueRow } from "@/types/catalogue";

const row = (name: string, extra: Partial<CatalogueRow> = {}): CatalogueRow => ({
  id: 1,
  kind: "video",
  library_id: 3,
  rel_path: `a/${name}`,
  name,
  has_thumbnail: false,
  has: [],
  missing: [],
  ...extra,
});

describe("toVideoItem", () => {
  it("joins the library root and the relative path and fills absent fields with null", () => {
    const item = toVideoItem(row("x.mp4"), "/media/");
    expect(item.path).toBe("/media/a/x.mp4");
    expect(item).toMatchObject({ size: 0, duration: null, video_bitrate: null, file_mtime: null });
  });

  it("builds the path from the disk's spelling when the row carries one", () => {
    const disk = "a/Café.mp4";
    const nfc = "a/Café.mp4";
    const item = toVideoItem(row("x.mp4", { rel_path: nfc, disk_rel_path: disk }), "/m");
    expect(item.path).toBe(`/m/${disk}`);
    expect(item.path).not.toBe(`/m/${nfc}`);
  });

  it("maps the catalogue names to the ones the player reads", () => {
    const item = toVideoItem(
      row("x.mp4", { codec: "h264", bitrate: 5, taken_at: 7, mtime: 9, size: 4 }),
      "/m",
    );
    expect(item).toMatchObject({ codec_name: "h264", video_bitrate: 5, file_date: 7, size: 4 });
    expect(item.scanned_at).toBe("9");
  });
});

describe("sortVideoItems", () => {
  const items = [
    toVideoItem(row("b10.mkv", { id: 1, size: 5 }), "/m"),
    toVideoItem(row("b2.mp4", { id: 2, size: 9, duration: 3 }), "/m"),
    toVideoItem(row("a.avi", { id: 3 }), "/m"),
  ];
  const names = (key: Parameters<typeof sortVideoItems>[1], dir: "asc" | "desc") =>
    sortVideoItems(items, key, dir).map((i) => i.filename);

  it("sorts names naturally and by extension", () => {
    expect(names("filename", "asc")).toEqual(["a.avi", "b2.mp4", "b10.mkv"]);
    expect(names("extension", "asc")).toEqual(["a.avi", "b10.mkv", "b2.mp4"]);
  });

  it("keeps files with no value last in either direction", () => {
    expect(names("duration", "asc")).toEqual(["b2.mp4", "b10.mkv", "a.avi"]);
    expect(names("duration", "desc")).toEqual(["b2.mp4", "b10.mkv", "a.avi"]);
    expect(names("size", "desc")).toEqual(["b2.mp4", "b10.mkv", "a.avi"]);
  });
});

describe("searchVideoItems", () => {
  it("matches the file name without case and returns everything for a blank search", () => {
    const items = [toVideoItem(row("Holiday.mp4"), "/m"), toVideoItem(row("other.mp4"), "/m")];
    expect(searchVideoItems(items, " HOLI ")).toHaveLength(1);
    expect(searchVideoItems(items, "  ")).toBe(items);
  });
});
