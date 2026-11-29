import { describe, expect, it } from "vitest";
import { audioFields, libraryFields, nameMatches, observatoryFields } from "./observatoryFields";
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
      "addedAt",
      "mtime",
      "duration",
      "resolution",
      "orientation",
    ]);
  });

  it("names the three dates for what they mean", () => {
    expect([F.takenAt!.label, F.addedAt!.label, F.mtime!.label]).toEqual([
      "Content date",
      "Added to library",
      "Date modified",
    ]);
  });

  it("filters each date on its own value, falling back to the file date when it has none", () => {
    const now = Date.now() / 1000;
    const recent = { n: 7, unit: "days" };
    const old = now - 86400 * 30;
    // A file with no content date or scan time is judged by its modified time.
    expect(F.takenAt!.test!(row({ takenAt: null, mtime: now - 86400 }), "gt", recent)).toBe(true);
    expect(F.addedAt!.test!(row({ addedAt: null, mtime: now - 86400 }), "gt", recent)).toBe(true);
    // Each date answers for itself: an old content date, freshly added.
    const shot = row({ takenAt: old, addedAt: now - 3600, mtime: now - 86400 * 2 });
    expect(F.takenAt!.test!(shot, "gt", recent)).toBe(false);
    expect(F.addedAt!.test!(shot, "gt", recent)).toBe(true);
    expect(F.mtime!.test!(shot, "gt", recent)).toBe(true);
  });

  it("matches kind", () => {
    expect(F.kind!.test!(row({ kind: "audio" }), "eq", "audio")).toBe(true);
    expect(F.kind!.test!(row({ kind: "image" }), "eq", "audio")).toBe(false);
  });

  it("reads the stored size as the displayed one, never swapping it again", () => {
    // The scanner stores a phone photo shot upright (EXIF 6) as 3000 x 4000, already portrait.
    const upright = row({ orientation: 6, width: 3000, height: 4000 });
    expect(F.orientation!.test!(upright, "eq", "portrait")).toBe(true);
    expect(F.orientation!.test!(upright, "eq", "landscape")).toBe(false);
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

describe("audioFields", () => {
  const A = Object.fromEntries(audioFields.map((f) => [f.key, f]));
  const rec = (over: Partial<ObsEntry> = {}) =>
    row({
      kind: "audio",
      name: "Rain on tin roof.flac",
      duration: 90,
      width: null,
      height: null,
      ...over,
    });

  it("offers what a recording has: name, size, the three dates and length", () => {
    expect(audioFields.map((f) => f.key)).toEqual([
      "filename",
      "size",
      "takenAt",
      "addedAt",
      "mtime",
      "duration",
    ]);
  });

  it("filters by name, length and modified date", () => {
    expect(A.filename!.test!(rec(), "contains", { text: "tin roof" })).toBe(true);
    expect(A.filename!.test!(rec(), "not_contains", { text: "tin roof" })).toBe(false);
    expect(A.duration!.test!(rec({ duration: 90 }), "gt", 60)).toBe(true);
    const now = Date.now() / 1000;
    expect(A.mtime!.test!(rec({ mtime: now - 86400 }), "gt", { n: 7, unit: "days" })).toBe(true);
    expect(A.mtime!.test!(rec({ mtime: now - 86400 * 30 }), "gt", { n: 7, unit: "days" })).toBe(
      false,
    );
  });
});

describe("nameMatches", () => {
  it("matches a part of the name, ignoring case and surrounding space", () => {
    expect(nameMatches("Forest at Dawn.WAV", "  dawn ")).toBe(true);
    expect(nameMatches("Forest at Dawn.WAV", "wav")).toBe(true);
    expect(nameMatches("Forest at Dawn.WAV", "rain")).toBe(false);
  });

  it("an empty or blank query matches everything", () => {
    expect(nameMatches("a.mp3", "")).toBe(true);
    expect(nameMatches("a.mp3", "   ")).toBe(true);
  });

  it("treats composed and decomposed accents as the same name", () => {
    expect(nameMatches("cafe\u0301.mp3", "caf\u00e9")).toBe(true);
    expect(nameMatches("caf\u00e9.mp3", "cafe\u0301")).toBe(true);
  });
});
