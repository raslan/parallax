import { describe, expect, it } from "vitest";
import { catalogueToVideoFile } from "@/lib/videoFile";
import { searchByName } from "@/lib/fileRows";
import { sortVideoFiles } from "@/lib/videoRows";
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

describe("sortVideoFiles", () => {
  const items = [
    catalogueToVideoFile(row("b10.mkv", { id: 1, size: 5 }), "/m"),
    catalogueToVideoFile(row("b2.mp4", { id: 2, size: 9, duration: 3 }), "/m"),
    catalogueToVideoFile(row("a.avi", { id: 3 }), "/m"),
  ];
  const names = (key: Parameters<typeof sortVideoFiles>[1], dir: "asc" | "desc") =>
    sortVideoFiles(items, key, dir).map((i) => i.filename);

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
