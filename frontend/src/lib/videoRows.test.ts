import { describe, expect, it } from "vitest";
import { catalogueToVideoFile } from "@/lib/videoFile";
import { searchByName, sortByValue } from "@/lib/fileRows";
import { VIDEO_SORTS, type FileSort } from "@/lib/fileSort";
import { videoSortValue } from "@/lib/videoRows";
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

describe("videoSortValue", () => {
  it("reads a value for every sort a video is offered", () => {
    const full = catalogueToVideoFile(
      row("a.mkv", {
        size: 1,
        duration: 2,
        width: 40,
        height: 30,
        codec: "hevc",
        bitrate: 3,
        fps: 25,
        taken_at: 4,
        added_at: "2026-01-02T00:00:00",
        mtime: 5,
      }),
      "/m",
    );
    const values = VIDEO_SORTS.map((o) => videoSortValue(full, o.value));
    expect(values).toEqual(["a.mkv", "mkv", 1, 2, 1200, "hevc", 3, 25, 4, full.created_at, 5]);
  });
});

describe("sorting videos", () => {
  const items = [
    catalogueToVideoFile(row("b10.mkv", { id: 1, size: 5 }), "/m"),
    catalogueToVideoFile(row("b2.mp4", { id: 2, size: 9, duration: 3 }), "/m"),
    catalogueToVideoFile(row("a.avi", { id: 3 }), "/m"),
  ];
  const names = (key: FileSort, dir: "asc" | "desc") =>
    sortByValue(items, (f) => videoSortValue(f, key), dir).map((i) => i.filename);

  it("sorts names naturally and by extension", () => {
    expect(names("name", "asc")).toEqual(["a.avi", "b2.mp4", "b10.mkv"]);
    expect(names("extension", "asc")).toEqual(["a.avi", "b10.mkv", "b2.mp4"]);
  });

  it("keeps files with no value last in either direction", () => {
    expect(names("duration", "asc")).toEqual(["b2.mp4", "b10.mkv", "a.avi"]);
    expect(names("duration", "desc")).toEqual(["b2.mp4", "b10.mkv", "a.avi"]);
    expect(names("size", "desc")).toEqual(["b2.mp4", "b10.mkv", "a.avi"]);
  });
});

describe("searchByName", () => {
  it("matches the file name without case and returns everything for a blank search", () => {
    const items = [
      catalogueToVideoFile(row("Holiday.mp4"), "/m"),
      catalogueToVideoFile(row("other.mp4"), "/m"),
    ];
    expect(searchByName(items, " HOLI ")).toHaveLength(1);
    expect(searchByName(items, "  ")).toBe(items);
  });

  it("matches a decomposed name against a composed search and back", () => {
    const nfd = [catalogueToVideoFile(row("Café.mp4".normalize("NFD")), "/m")];
    const nfc = [catalogueToVideoFile(row("Café.mp4".normalize("NFC")), "/m")];
    expect(searchByName(nfd, "café".normalize("NFC"))).toHaveLength(1);
    expect(searchByName(nfc, "café".normalize("NFD"))).toHaveLength(1);
  });
});
