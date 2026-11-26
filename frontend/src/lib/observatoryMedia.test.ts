import { describe, expect, it } from "vitest";
import { coverColor, coverStyle, entryAspect, folderImage } from "./observatoryMedia";
import type { ObsEntry } from "@/types/observatory";

describe("coverColor", () => {
  it.each(["#e11d48", "#E11D48", "#000000"])("accepts the hex %s", (hex) => {
    expect(coverColor(hex)).toBe(hex);
  });

  it.each([null, "", "rose", "#fff", "#12345", "#1234567", "#gg0000", "red; x: y", "url(#a)"])(
    "falls back for %j",
    (junk) => {
      expect(coverColor(junk)).toBeUndefined();
    },
  );
});

describe("coverStyle", () => {
  it("sets --ob-cover from a valid hex", () => {
    expect(coverStyle("#336699")).toEqual({ "--ob-cover": "#336699" });
  });

  it("is empty when there is no usable colour, so the glow keeps the accent", () => {
    expect(coverStyle(null)).toEqual({});
    expect(coverStyle("nope")).toEqual({});
  });
});

describe("entryAspect", () => {
  const e = (over: Partial<ObsEntry>) =>
    ({ width: 4000, height: 3000, orientation: 1, ...over }) as ObsEntry;

  it("is the stored width over height: the scanner already applied the EXIF rotation", () => {
    expect(entryAspect(e({}))).toBeCloseTo(4 / 3);
    // A phone photo shot upright (EXIF 6) arrives as 3000 x 4000 and must stay portrait.
    expect(entryAspect(e({ width: 3000, height: 4000, orientation: 6 }))).toBeCloseTo(3 / 4);
  });

  it("is square when a size is missing", () => {
    expect(entryAspect(e({ width: null, height: null }))).toBe(1);
  });
});

describe("folderImage", () => {
  const f = { cover: "a/auto.jpg", coverPicked: false, latest: "a/newest.mp4" };

  it("shows the cover you picked over everything", () => {
    expect(folderImage({ ...f, cover: "a/mine.jpg", coverPicked: true })).toBe("a/mine.jpg");
  });

  it("else the newest photo or video, else the automatic cover, else nothing", () => {
    expect(folderImage(f)).toBe("a/newest.mp4");
    expect(folderImage({ ...f, latest: null })).toBe("a/auto.jpg");
    expect(folderImage({ cover: null, coverPicked: false, latest: null })).toBeNull();
  });
});
