import { describe, expect, it } from "vitest";
import { countParts } from "./observatoryCounts";

const c = (over: Partial<Record<"video" | "image" | "audio" | "folders", number>> = {}) => ({
  video: 0,
  image: 0,
  audio: 0,
  folders: 0,
  ...over,
});

describe("countParts", () => {
  it("lists folders, photos, videos and recordings, skipping zeros", () => {
    expect(countParts(c({ folders: 2, image: 3, video: 4, audio: 5 }))).toEqual([
      "2 folders",
      "3 photos",
      "4 videos",
      "5 recordings",
    ]);
    expect(countParts(c({ video: 1 }))).toEqual(["1 video"]);
    expect(countParts(c())).toEqual([]);
  });

  it("uses the singular for exactly one, never '1 folders'", () => {
    expect(countParts(c({ folders: 1, image: 1, video: 1, audio: 1 }))).toEqual([
      "1 folder",
      "1 photo",
      "1 video",
      "1 recording",
    ]);
  });

  it("can leave recordings or photos and videos out, and call recordings files", () => {
    const all = c({ folders: 1, image: 2, video: 3, audio: 1 });
    expect(countParts(all, { audio: null })).toEqual(["1 folder", "2 photos", "3 videos"]);
    expect(countParts(all, { media: false, audio: "file" })).toEqual(["1 folder", "1 file"]);
    expect(countParts(c({ audio: 4 }), { media: false, audio: "file" })).toEqual(["4 files"]);
  });
});
