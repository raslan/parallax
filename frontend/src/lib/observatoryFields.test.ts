import { describe, expect, it } from "vitest";
import { libraryFields, observatoryFields } from "./observatoryFields";
import type { ObsEntry } from "@/types/observatory";

const F = Object.fromEntries(observatoryFields.map((f) => [f.key, f]));

const row = (over: Partial<ObsEntry>): ObsEntry => ({
  relPath: "a/x.jpg",
  name: "x.jpg",
  kind: "image",
  size: 1024 * 1024,
  mtime: 0,
  width: 4000,
  height: 3000,
  duration: null,
  orientation: 1,
  takenAt: null,
  missing: false,
  favorite: false,
  ...over,
});

describe("observatoryFields", () => {
  it("offers only the cheap catalogue fields", () => {
    expect(observatoryFields.map((f) => f.key)).toEqual([
      "filename",
      "kind",
      "size",
      "takenAt",
      "duration",
      "resolution",
      "orientation",
    ]);
  });

  it("matches kind", () => {
    expect(F.kind!.test!(row({ kind: "audio" }), "eq", "audio")).toBe(true);
    expect(F.kind!.test!(row({ kind: "image" }), "eq", "audio")).toBe(false);
  });

  it("swaps width and height for EXIF-rotated images", () => {
    const rotatedRow = row({ orientation: 6 });
    expect(F.orientation!.test!(rotatedRow, "eq", "portrait")).toBe(true);
    expect(F.orientation!.test!(row({}), "eq", "landscape")).toBe(true);
  });

  it("matches names after NFC normalisation", () => {
    const decomposed = row({ name: "café.jpg" });
    expect(F.filename!.test!(decomposed, "contains", { text: "café" })).toBe(true);
  });
});

describe("libraryFields", () => {
  it("is the same set without an Audio kind option", () => {
    expect(libraryFields.map((f) => f.key)).toEqual(observatoryFields.map((f) => f.key));
    const kind = libraryFields.find((f) => f.key === "kind")!;
    expect(kind.options?.map((o) => o.value)).toEqual(["video", "image"]);
  });
});
