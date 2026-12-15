import { describe, expect, it } from "vitest";
import { clusterImages, imageDefaultCriteria } from "./clusterImages";
import type { DuplicateCriteria } from "@/types/duplicate";
import type { ImageFile } from "@/types/image";

const image = (id: number, phash: bigint | null, extra: Partial<ImageFile> = {}): ImageFile =>
  ({
    id,
    filename: `${id}.jpg`,
    extension: ".jpg",
    size: 100,
    width: 100,
    height: 100,
    exif_date: null,
    file_mtime: null,
    phash: phash === null ? null : phash.toString(),
    ...extra,
  }) as ImageFile;

const criteria = (patch: Partial<DuplicateCriteria> = {}): DuplicateCriteria => ({
  ...imageDefaultCriteria(),
  ...patch,
});

const ids = (files: ImageFile[], patch: Partial<DuplicateCriteria> = {}) =>
  clusterImages(files, criteria(patch)).map((g) => g.files.map((f) => f.id).sort());

describe("clusterImages", () => {
  it("chains near matches into one group and leaves the rest out", () => {
    const files = [image(1, 0n), image(2, 0b11n), image(3, 0b1111n), image(4, -1n)];
    expect(ids(files, { phash_threshold: 2 })).toEqual([[1, 2, 3]]);
    expect(ids(files, { phash_threshold: 1 })).toEqual([]);
  });

  it("compares all 64 bits of signed values", () => {
    const files = [image(1, 0n), image(2, -(1n << 63n))];
    expect(ids(files, { phash_threshold: 0 })).toEqual([]);
    expect(ids(files, { phash_threshold: 1 })).toEqual([[1, 2]]);
  });

  it("skips images without a fingerprint while Visual is on", () => {
    expect(ids([image(1, null), image(2, null)], { phash_threshold: 64 })).toEqual([]);
  });

  it("lists the suggested keeper first", () => {
    const [group] = clusterImages(
      [image(1, 0n), image(2, 0n, { width: 200, height: 200 })],
      criteria(),
    );
    expect(group!.keep_id).toBe(2);
    expect(group!.files.map((f) => f.id)).toEqual([2, 1]);
  });

  it("every added criterion must match too", () => {
    const files = [image(1, 0n), image(2, 0n), image(3, 0n, { size: 5 })];
    expect(ids(files)).toEqual([[1, 2, 3]]);
    expect(ids(files, { use_size: true })).toEqual([[1, 2]]);
  });

  it("matches without fingerprints once Visual is off", () => {
    const files = [image(1, null), image(2, null), image(3, null, { width: 50 })];
    expect(ids(files, { use_phash: false, use_resolution: true })).toEqual([[1, 2]]);
  });

  it("compares the content date, falling back to the date modified", () => {
    const files = [
      image(1, null, { exif_date: 1000 }),
      image(2, null, { file_mtime: 1000 }),
      image(3, null, { exif_date: 900_000, file_mtime: 1000 }),
    ];
    const on = { use_phash: false, use_content_date: true, content_date_tolerance: 10 };
    expect(ids(files, on)).toEqual([[1, 2]]);
    expect(ids(files, { ...on, date_basis: "modified" })).toEqual([[2, 3]]);
  });

  it("splits by orientation and by filename", () => {
    const files = [
      image(1, null, { filename: "holiday.jpg" }),
      image(2, null, { filename: "holiday_2.jpg" }),
      image(3, null, { filename: "invoice.png", width: 50 }),
    ];
    expect(ids(files, { use_phash: false, use_orientation: true })).toEqual([[1, 2]]);
    expect(ids(files, { use_phash: false, use_filename: true })).toEqual([[1, 2]]);
  });

  it("shows everything as one group with no criterion, as video does", () => {
    expect(ids([image(1, null), image(2, null)], { use_phash: false })).toEqual([[1, 2]]);
    expect(ids([], { use_phash: false })).toEqual([]);
  });
});
