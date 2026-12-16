import { describe, expect, it } from "vitest";
import { catalogueToVideoFile, heavyById } from "@/lib/videoFile";
import type { CatalogueRow } from "@/types/catalogue";

const row: CatalogueRow = {
  id: 4,
  kind: "video",
  library_id: 2,
  rel_path: "d/clip.mp4",
  name: "clip.mp4",
  size: 10,
  mtime: 90,
  codec: "h264",
  bitrate: 4000,
  width: 640,
  height: 360,
  fps: 30,
  status: "done",
  scanned: true,
  has_thumbnail: true,
  has: [],
  missing: [],
};

describe("catalogueToVideoFile", () => {
  it("maps slim fields onto the full file and nulls what is absent", () => {
    const file = catalogueToVideoFile(row, "/m/lib/", undefined);
    expect(file.path).toBe("/m/lib/d/clip.mp4");
    expect(file).toMatchObject({
      codec_name: "h264",
      video_bitrate: 4000,
      file_width: 640,
      file_fps: 30,
      status: "done",
      scanned_at: "90",
      phash: null,
      audio_tracks: null,
    });
  });

  it("is unscanned when the probe has not run, and takes the disk spelling for the path", () => {
    const file = catalogueToVideoFile(
      { ...row, scanned: false, status: undefined, disk_rel_path: "d/clíp.mp4" },
      "/m",
    );
    expect(file.scanned_at).toBeNull();
    expect(file.status).toBe("unknown");
    expect(file.path).toBe("/m/d/clíp.mp4");
  });

  it("builds the path from the disk's spelling, not the NFC one", () => {
    const disk = "a/Cafe\u0301.mp4";
    const nfc = "a/Caf\u00e9.mp4";
    const file = catalogueToVideoFile({ ...row, rel_path: nfc, disk_rel_path: disk }, "/m");
    expect(file.path).toBe(`/m/${disk}`);
    expect(file.path).not.toBe(`/m/${nfc}`);
  });

  it("takes heavy values joined by id", () => {
    const heavy = heavyById([{ id: 4, phash: "9", audio_tracks: [] }]);
    const file = catalogueToVideoFile(row, "/m", heavy.get(4));
    expect([file.phash, file.audio_tracks]).toEqual(["9", []]);
    expect(heavyById(undefined).size).toBe(0);
  });
});
