import { describe, expect, it } from "vitest";
import { AUDIO_SORTS, defaultSortDir, FILE_SORTS, IMAGE_SORTS, VIDEO_SORTS } from "./fileSort";

const labels = (options: { label: string }[]) => options.map((o) => o.label);

describe("the shared sorts", () => {
  it("offers a video every one, in one order", () => {
    expect(VIDEO_SORTS).toEqual(FILE_SORTS);
    expect(labels(VIDEO_SORTS)).toEqual([
      "Name",
      "Extension",
      "Size",
      "Duration",
      "Resolution",
      "Codec",
      "Bitrate",
      "Framerate",
      "Content date",
      "Added to library",
      "Date modified",
    ]);
  });

  it("leaves out only what a kind has no value for", () => {
    const missing = (options: { label: string }[]) =>
      labels(FILE_SORTS).filter((l) => !labels(options).includes(l));
    expect(missing(AUDIO_SORTS)).toEqual(["Resolution", "Framerate"]);
    expect(missing(IMAGE_SORTS)).toEqual(["Duration", "Codec", "Bitrate", "Framerate"]);
  });

  it("starts text A to Z and everything else largest, longest or newest first", () => {
    const up = FILE_SORTS.filter((o) => defaultSortDir(o.value) === "asc");
    expect(up.map((o) => o.value)).toEqual(["name", "extension", "codec"]);
    expect(defaultSortDir("savings")).toBe("desc");
  });
});
