import { describe, expect, it } from "vitest";
import { imageFields } from "./imageFields";
import type { ImageFile } from "@/types/image";

const filename = imageFields.find((f) => f.key === "filename");

const row = (name: string) => ({ filename: name, detections: [] }) as unknown as ImageFile;
const test = (name: string, operator: string, text: string) =>
  filename!.test!(row(name), operator as never, { text });

describe("image favorite filter", () => {
  it("matches starred rows with is, and the rest with is not", () => {
    const f = imageFields.find((x) => x.key === "favorite")!;
    const starred = { favorite: true } as ImageFile;
    const plain = { favorite: false } as ImageFile;
    expect([f.test!(starred, "eq", true), f.test!(plain, "eq", true)]).toEqual([true, false]);
    expect([f.test!(starred, "neq", true), f.test!(plain, "neq", true)]).toEqual([false, true]);
  });
});

describe("image filename filter", () => {
  it("contains finds the upscaled copies, case-insensitively", () => {
    expect(test("holiday_2x.jpg", "contains", "_2x")).toBe(true);
    expect(test("HOLIDAY_2X.JPG", "contains", "_2x")).toBe(true);
    expect(test("holiday.jpg", "contains", "_2x")).toBe(false);
  });

  it("doesn't contain is the exact complement", () => {
    expect(test("holiday_2x.jpg", "not_contains", "_2x")).toBe(false);
    expect(test("holiday.jpg", "not_contains", "_2x")).toBe(true);
  });

  it("an empty query matches everything", () => {
    expect(test("anything.png", "contains", "  ")).toBe(true);
    expect(test("anything.png", "not_contains", "")).toBe(true);
  });
});

describe("image format filter", () => {
  const f = imageFields.find((x) => x.key === "format")!;

  it.each([
    ["jpg", "jpeg"],
    ["JPEG", "jpeg"],
    ["MPO", "jpeg"],
    ["png", "png"],
    ["webp", "webp"],
    ["gif", "gif"],
    ["heic", "heic"],
    ["heif", "heic"],
    ["avif", "avif"],
  ])("files a .%s picture under one choice, %s", (extension, choice) => {
    const picked = f.options!.filter((o) => f.test!({ extension } as ImageFile, "eq", o.value));
    expect(picked.map((o) => o.value)).toEqual([choice]);
  });

  it("has is not, and matches neither without a format", () => {
    expect(f.test!({ extension: "png" } as ImageFile, "neq", "jpeg")).toBe(true);
    expect(f.test!({ extension: "" } as ImageFile, "eq", "jpeg")).toBe(false);
    expect(f.test!({ extension: "" } as ImageFile, "neq", "jpeg")).toBe(false);
  });
});

describe("image camera and Live Photo filters", () => {
  const of = (key: string) => imageFields.find((x) => x.key === key)!;

  it("finds a camera by part of its name, and leaves out pictures that name none", () => {
    const shot = { exif_camera: "Acme One" } as ImageFile;
    const none = { exif_camera: null } as ImageFile;
    const camera = of("camera");
    expect(camera.test!(shot, "contains", { text: "acme" })).toBe(true);
    expect(camera.test!(shot, "not_contains", { text: "acme" })).toBe(false);
    expect(camera.test!(none, "contains", { text: "acme" })).toBe(false);
    expect(camera.test!(none, "not_contains", { text: "acme" })).toBe(false);
  });

  it("hides nothing while no camera is typed", () => {
    const none = { exif_camera: null } as ImageFile;
    for (const op of ["contains", "not_contains"] as const)
      expect(of("camera").test!(none, op, { text: " " })).toBe(true);
  });

  it("tells Live Photos from the rest", () => {
    const live = { live_clip: "a/x.mov" } as ImageFile;
    expect(of("live_photo").test!(live, "eq", true)).toBe(true);
    expect(of("live_photo").test!({} as ImageFile, "neq", true)).toBe(true);
  });
});

describe("image dates", () => {
  const byKey = Object.fromEntries(imageFields.map((f) => [f.key, f]));
  const NOW = Math.floor(Date.now() / 1000);
  const recent = { n: 7, unit: "days" };

  it("offers the three dates under their own names", () => {
    expect([byKey.date!.label, byKey.added!.label, byKey.file_modified!.label]).toEqual([
      "Content date",
      "Added to library",
      "Date modified",
    ]);
    expect(byKey.file_added).toBeUndefined();
  });

  it("judges a picture with no embedded date by its date modified", () => {
    const recent = { n: 7, unit: "days" };
    const img = {
      exif_date: null,
      file_mtime: NOW - 86400,
      created_at: new Date().toISOString().replace("Z", ""),
    } as unknown as ImageFile;
    expect(byKey.date!.test!(img, "gt", recent)).toBe(true);
    expect(byKey.date!.test!({ ...img, file_mtime: NOW - 400 * 86400 }, "gt", recent)).toBe(false);
  });

  it("filters each date on its own value and never matches a missing one", () => {
    const fresh = new Date().toISOString().replace("Z", "");
    const img = {
      exif_date: NOW - 400 * 86400,
      file_mtime: NOW - 300 * 86400,
      created_at: fresh,
    } as unknown as ImageFile;
    expect(byKey.date!.test!(img, "gt", recent)).toBe(false);
    expect(byKey.file_modified!.test!(img, "gt", recent)).toBe(false);
    expect(byKey.added!.test!(img, "gt", recent)).toBe(true);
    const none = { exif_date: null, file_mtime: null, created_at: fresh } as unknown as ImageFile;
    expect(byKey.date!.test!(none, "lt", recent)).toBe(false);
    expect(byKey.file_modified!.test!(none, "lt", recent)).toBe(false);
  });
});
