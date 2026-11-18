import { describe, it, expect } from "vitest";
import { countConvertedToJpeg } from "./imageFormats";

describe("countConvertedToJpeg", () => {
  it("counts HEIC, HEIF and AVIF with or without a dot, in any case", () => {
    expect(
      countConvertedToJpeg([{ extension: ".HEIC" }, { extension: "heif" }, { extension: ".avif" }]),
    ).toBe(3);
  });

  it("does not count formats that are saved as they are", () => {
    expect(
      countConvertedToJpeg([{ extension: ".jpg" }, { extension: ".png" }, { extension: ".webp" }]),
    ).toBe(0);
  });

  it("is 0 for an empty list", () => {
    expect(countConvertedToJpeg([])).toBe(0);
  });
});
