import { describe, expect, it } from "vitest";
import {
  aggregateEstimate,
  cappedSize,
  countConverted,
  formatGroup,
  liveKeepClipAllowed,
  outputExtension,
} from "./imageCompress";
import { countConvertedToJpeg } from "./imageFormats";
import type { ImageCompressEstimateResponse } from "@/types/imageCompress";

// The cases below equal backend/tests/test_image_compress_plan.py, so drift fails on both sides.

describe("cappedSize", () => {
  it.each([
    [4000, 3000, 1080, [1440, 1080]], // landscape
    [3000, 4000, 1080, [1080, 1440]], // portrait
    [4000, 4000, 1080, [1080, 1080]], // square
    [1000, 800, 1080, [1000, 800]], // already small
    [1000, 1080, 1080, [1000, 1080]], // short side equal to cap
    [4000, 3000, null, [4000, 3000]], // no cap
    [4000, 3000, 5000, [4000, 3000]], // cap above size
    [4001, 3001, 1000, [1333, 1000]], // exact, not rounded to even
  ])("%i x %i capped at %s is %j", (w, h, cap, expected) => {
    expect(cappedSize(w, h, cap)).toEqual(expected);
  });
});

describe("outputExtension", () => {
  const sameCases: [string, string][] = [
    [".jpg", ".jpg"],
    [".JPG", ".jpg"],
    [".jpeg", ".jpeg"],
    [".JPEG", ".jpeg"],
    [".png", ".png"],
    [".webp", ".webp"],
    [".heic", ".jpg"],
    [".HEIF", ".jpg"],
    [".avif", ".jpg"],
  ];
  it.each(sameCases)("same: %s is %s", (ext, out) => {
    expect(outputExtension(ext, "same")).toBe(out);
  });

  it("accepts an extension without the dot", () => {
    expect(outputExtension("HEIC", "same")).toBe(".jpg");
  });

  it("keeps an already-JPEG extension when jpeg is chosen", () => {
    expect(outputExtension(".jpeg", "jpeg")).toBe(".jpeg");
    expect(outputExtension(".JPEG", "jpeg")).toBe(".jpeg");
    expect(outputExtension(".JPG", "jpeg")).toBe(".jpg");
  });

  it.each([".png", ".webp", ".heic", ".heif", ".avif"])("%s to each format", (ext) => {
    expect(outputExtension(ext, "jpeg")).toBe(".jpg");
    expect(outputExtension(ext, "webp")).toBe(".webp");
    expect(outputExtension(ext, "png")).toBe(".png");
  });

  it.each([".jpg", ".jpeg"])("%s to webp and png", (ext) => {
    expect(outputExtension(ext, "webp")).toBe(".webp");
    expect(outputExtension(ext, "png")).toBe(".png");
  });
});

describe("formatGroup", () => {
  it.each([
    [".JPG", "jpg"],
    [".jpeg", "jpg"],
    [".png", "png"],
    [".webp", "webp"],
    [".HEIC", "heic"],
    [".heif", "heic"],
    [".avif", "avif"],
  ])("%s is %s", (ext, group) => {
    expect(formatGroup(ext)).toBe(group);
  });
});

describe("liveKeepClipAllowed", () => {
  it.each([
    [".jpg", "same", false, true],
    [".jpg", "same", true, false],
    [".heic", "same", false, true],
    [".heic", "jpeg", false, true],
    [".heic", "webp", false, false],
    [".heic", "png", false, false],
    [".jpg", "png", false, false],
    [".jpg", "webp", false, false],
    [".png", "jpeg", false, true],
    [".png", "same", false, false],
  ] as const)("%s %s strip=%s is %s", (ext, fmt, strip, allowed) => {
    expect(liveKeepClipAllowed(ext, fmt, strip)).toBe(allowed);
  });
});

describe("countConverted", () => {
  const files = [
    { extension: ".jpg" },
    { extension: ".jpeg" },
    { extension: ".png" },
    { extension: ".heic" },
    { extension: "avif" },
  ];

  it("counts HEIC, HEIF and AVIF with same", () => {
    expect(countConverted(files, "same")).toBe(2);
    expect(countConvertedToJpeg(files)).toBe(2);
  });

  it("counts every file whose extension changes", () => {
    expect(countConverted(files, "jpeg")).toBe(3); // png, heic, avif
    expect(countConverted(files, "webp")).toBe(5);
  });
});

describe("aggregateEstimate", () => {
  const files = [
    { id: 1, extension: ".jpg", size: 1000 },
    { id: 2, extension: ".jpeg", size: 1000 },
    { id: 3, extension: ".png", size: 500 },
    { id: 4, extension: ".heic", size: 400 },
  ];
  const estimate: ImageCompressEstimateResponse = {
    samples: [],
    groups: {
      jpg: { sampled: 2, files: 2, size_in: 2000, size_out: 1000, estimated: true },
      png: { sampled: 1, files: 1, size_in: 500, size_out: 600, estimated: false },
    },
    budget_exhausted: false,
  };

  it("scales each estimated group by its sampled ratio and flags the rest", () => {
    const { selection, library } = aggregateEstimate(files, estimate, new Set([1, 3]));
    expect(selection.sizeIn).toBe(1000);
    expect(selection.sizeOut).toBe(500);
    expect(selection.notEstimated).toEqual(["png"]);
    expect(library.sizeIn).toBe(2000);
    expect(library.sizeOut).toBe(1000);
    expect(library.notEstimated).toEqual(["png", "heic"]);
  });

  it("returns per-group rows with a ratio only when estimated", () => {
    const { library } = aggregateEstimate(files, estimate, new Set());
    const jpg = library.groups.find((g) => g.group === "jpg");
    expect(jpg).toMatchObject({ files: 2, sizeIn: 2000, sizeOut: 1000, estimated: true });
    expect(library.groups.find((g) => g.group === "heic")?.estimated).toBe(false);
    expect(library.groups.find((g) => g.group === "heic")?.sizeOut).toBeNull();
  });

  it("treats an estimated group with no sampled input bytes as not estimated", () => {
    const zero: ImageCompressEstimateResponse = {
      samples: [],
      groups: { jpg: { sampled: 1, files: 2, size_in: 0, size_out: 0, estimated: true } },
      budget_exhausted: false,
    };
    const { selection } = aggregateEstimate(files, zero, new Set([1]));
    expect(selection.notEstimated).toEqual(["jpg"]);
    expect(selection.sizeIn).toBe(0);
    expect(selection.groups[0]).toMatchObject({ estimated: false, sizeOut: null });
  });

  it("gives zero totals for an empty selection even with an estimate", () => {
    const { selection } = aggregateEstimate(files, estimate, new Set());
    expect(selection).toEqual({ sizeIn: 0, sizeOut: 0, groups: [], notEstimated: [] });
  });

  it("handles a missing estimate", () => {
    const { selection } = aggregateEstimate(files, null, new Set([1]));
    expect(selection.notEstimated).toEqual(["jpg"]);
    expect(selection.sizeIn).toBe(0);
  });
});
