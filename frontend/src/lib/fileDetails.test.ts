import { describe, expect, it } from "vitest";
import { detailGroups, detailSummary, searchGroups } from "@/lib/fileDetails";
import type { FileDetails, JsonObject } from "@/types/fileDetails";

const off = { default: 0, forced: 0, attached_pic: 0 };

const ffprobe: JsonObject = {
  programs: [],
  streams: [
    {
      index: 0,
      codec_name: "h264",
      codec_type: "video",
      width: 1920,
      height: 1080,
      level: 41,
      avg_frame_rate: "24000/1001",
      disposition: off,
    },
    {
      index: 1,
      codec_name: "aac",
      codec_type: "audio",
      channel_layout: "5.1(side)",
      channels: 6,
      disposition: { ...off, default: 1 },
      tags: { language: "eng" },
    },
    {
      index: 2,
      codec_name: "aac",
      codec_type: "audio",
      channels: 2,
      disposition: off,
      tags: { language: "ger", title: "Commentary" },
    },
    { index: 3, codec_name: "subrip", codec_type: "subtitle", disposition: off },
    {
      index: 4,
      codec_type: "attachment",
      disposition: off,
      tags: { filename: "font.ttf", mimetype: "font/ttf" },
    },
  ],
  chapters: [
    { id: 1, start_time: "0.000000", end_time: "61.000000", tags: { title: "Opening" } },
    { id: 2, start_time: "61.000000", end_time: "120.000000" },
  ],
  format: {
    filename: "/m/two.mkv",
    format_name: "matroska,webm",
    duration: "120.500000",
    size: "49500000",
    bit_rate: "195748",
    tags: { ENCODER: "Lavf62" },
  },
};

const details: FileDetails = {
  path: "/m/two.mkv",
  tools: {
    ffprobe: { data: ffprobe, error: null },
    exiftool: {
      data: { SourceFile: "/m/two.mkv", "File:FileType": "MKV", "Track1:CodecID": "V_MPEG4" },
      error: null,
    },
    mkvmerge: { data: { container: { type: "Matroska" }, errors: [] }, error: null },
  },
};

const valuesOf = (d: FileDetails, title: string) =>
  Object.fromEntries(detailGroups(d).find((g) => g.title === title)?.values ?? []);

describe("detailGroups", () => {
  it("has a group for the file, each track, and each tool", () => {
    expect(detailGroups(details).map((g) => g.title)).toEqual([
      "File and container",
      "Video track 1",
      "Audio track 1",
      "Audio track 2",
      "Subtitle track 1",
      "Attachment 1",
      "Chapters",
      "ExifTool, File",
      "ExifTool, Track1",
      "mkvmerge",
    ]);
  });

  it("explains sizes, lengths and bitrates beside the exact value", () => {
    expect(valuesOf(details, "File and container")).toMatchObject({
      Size: "49500000 (47.2 MB)",
      Duration: "120.500000 (2:00)",
      "Bit rate": "195748 (196 kbps)",
      "Tag: ENCODER": "Lavf62",
    });
  });

  it("says which flags a track has, not the ones it lacks", () => {
    expect(valuesOf(details, "Audio track 1").Disposition).toBe("default");
    expect(valuesOf(details, "Audio track 2").Disposition).toBe("none");
  });

  it("lists chapters by time", () => {
    expect(valuesOf(details, "Chapters")).toEqual({
      "1. Opening": "0:00 to 1:01",
      "2.": "1:01 to 2:00",
    });
  });

  it("shows a tool's error in its place", () => {
    const failed: FileDetails = {
      path: "/m/a.mkv",
      tools: {
        ffprobe: { data: null, error: "Took too long" },
        exiftool: details.tools.exiftool,
        mkvmerge: { data: null, error: "Not available" },
      },
    };
    expect(detailGroups(failed).map((g) => [g.title, g.error])).toEqual([
      ["File and container", "Took too long"],
      ["ExifTool, File", undefined],
      ["ExifTool, Track1", undefined],
      ["mkvmerge", "Not available"],
    ]);
  });
});

describe("detailSummary", () => {
  it("is size and length, picture, sound", () => {
    expect(detailSummary(details)).toEqual([
      "47.2 MB, 2:00",
      "H264, 1920×1080, 23.976 fps",
      "2 audio tracks: AAC 5.1(side), AAC 2 channels",
    ]);
  });

  it("leaves out what a file does not have", () => {
    const image: FileDetails = {
      path: "/m/a.jpg",
      tools: {
        ffprobe: {
          data: {
            streams: [{ codec_type: "video", codec_name: "mjpeg", width: 40, height: 30 }],
            format: { size: "1024" },
          },
          error: null,
        },
        exiftool: { data: { "File:FileType": "JPEG" }, error: null },
      },
    };
    expect(detailSummary(image)).toEqual(["1.0 KB", "JPEG, 40×30"]);
    expect(detailSummary({ path: "/m/a", tools: {} })).toEqual([]);
  });
});

describe("searchGroups", () => {
  it("keeps the values whose name or value matches", () => {
    expect(searchGroups(detailGroups(details), "level")).toEqual([
      { title: "Video track 1", values: [["Level", "41"]] },
    ]);
    expect(searchGroups(detailGroups(details), "commentary")).toEqual([
      { title: "Audio track 2", values: [["Tag: title", "Commentary"]] },
    ]);
    expect(searchGroups(detailGroups(details), "nothing here")).toEqual([]);
  });

  it("keeps a whole group when its title matches", () => {
    expect(searchGroups(detailGroups(details), "chapters")[0]?.values).toHaveLength(2);
  });
});
