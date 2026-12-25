import { describe, expect, it } from "vitest";
import { audioFields } from "./audioFields";
import type { FieldDef } from "@/hooks/useQueryBuilder";
import type { AudioFile } from "@/types/audio";

const F = Object.fromEntries(audioFields.map((f) => [f.key, f])) as Record<
  "duration" | "date" | "size" | "filename",
  FieldDef<AudioFile>
>;

function row(over: Partial<AudioFile>): AudioFile {
  return {
    favorite: false,
    id: 1,
    library_id: 1,
    path: "/x.mp3",
    filename: "x.mp3",
    extension: ".mp3",
    size: 10 * 1024 * 1024,
    duration: 120,
    codec_name: "mp3",
    bitrate: 128000,
    sample_rate: 44100,
    channels: 2,
    channel_layout: "stereo",
    file_date: Math.floor(Date.now() / 1000),
    file_mtime: null,
    status: "done",
    scan_error: null,
    scanned_at: null,
    compressed_at: null,
    shared_audio: null,
    created_at: "",
    ...over,
  };
}

describe("audioFields", () => {
  it("matches starred rows with is, and the rest with is not", () => {
    const f = audioFields.find((x) => x.key === "favorite")!;
    const starred = row({ favorite: true });
    const plain = row({ favorite: false });
    expect([f.test!(starred, "eq", true), f.test!(plain, "eq", true)]).toEqual([true, false]);
    expect([f.test!(starred, "neq", true), f.test!(plain, "neq", true)]).toEqual([false, true]);
  });

  it.each([
    ["mp3", "mp3"],
    ["aac", "aac"],
    ["opus", "opus"],
    ["vorbis", "vorbis"],
    ["flac", "flac"],
    ["alac", "alac"],
    ["pcm_s16le", "pcm"],
    ["pcm_s24be", "pcm"],
    ["wmav2", "wma"],
    ["ac3", "ac3"],
    ["eac3", "eac3"],
    ["tta", "other"],
  ])("files a %s recording under one codec choice, %s", (codec, choice) => {
    const f = audioFields.find((x) => x.key === "codec")!;
    const picked = f.options!.filter((o) => f.test!(row({ codec_name: codec }), "eq", o.value));
    expect(picked.map((o) => o.value)).toEqual([choice]);
  });

  it("has a field for everything a recording carries", () => {
    expect(audioFields.map((f) => f.key)).toEqual([
      "extension",
      "size",
      "duration",
      "codec",
      "bitrate",
      "channels",
      "sample_rate",
      "date",
      "added",
      "file_modified",
      "favorite",
      "filename",
    ]);
  });

  it("reads the bitrate in kbps and the sample rate in kHz", () => {
    const of = (key: string) => audioFields.find((x) => x.key === key)!;
    expect(of("bitrate").test!(row({ bitrate: 192000 }), "gt", 128)).toBe(true);
    expect(of("bitrate").test!(row({ bitrate: null }), "lt", 128)).toBe(false);
    expect(of("sample_rate").test!(row({ sample_rate: 44100 }), "eq", 44.1)).toBe(true);
    expect(of("sample_rate").test!(row({ sample_rate: 22050 }), "lt", 44.1)).toBe(true);
  });

  it("duration gt / lt", () => {
    expect(F.duration.test!(row({ duration: 40 }), "gt", 30)).toBe(true);
    expect(F.duration.test!(row({ duration: 20 }), "gt", 30)).toBe(false);
    expect(F.duration.test!(row({ duration: 20 }), "lt", 30)).toBe(true);
    expect(F.duration.test!(row({ duration: null }), "lt", 30)).toBe(false);
  });

  it("content date before / after an offset", () => {
    const old = Math.floor(Date.now() / 1000) - 40 * 86400;
    expect(F.date.test!(row({ file_date: old }), "lt", { n: 30, unit: "days" })).toBe(true);
    expect(F.date.test!(row({ file_date: old }), "gt", { n: 30, unit: "days" })).toBe(false);
    expect(F.date.test!(row({ file_date: null }), "lt", { n: 30, unit: "days" })).toBe(false);
  });

  it("file size in MB gt / lt", () => {
    expect(F.size.test!(row({ size: 600 * 1024 * 1024 }), "gt", 500)).toBe(true);
    expect(F.size.test!(row({ size: 50 * 1024 * 1024 }), "gt", 500)).toBe(false);
    expect(F.size.test!(row({ size: 50 * 1024 * 1024 }), "lt", 100)).toBe(true);
  });

  it("filename contains / not_contains / fuzzy", () => {
    expect(
      F.filename.test!(row({ filename: "podcast ep1.mp3" }), "contains", { text: "podcast" }),
    ).toBe(true);
    expect(
      F.filename.test!(row({ filename: "music.mp3" }), "not_contains", { text: "podcast" }),
    ).toBe(true);
    expect(
      F.filename.test!(row({ filename: "the daily show.mp3" }), "fuzzy_contains", {
        text: "the daily show",
        threshold: 80,
      }),
    ).toBe(true);
  });
});

describe("audioFields dates", () => {
  const dates = Object.fromEntries(audioFields.map((f) => [f.key, f]));

  it("offers the three dates under their own names", () => {
    expect([dates.date!.label, dates.added!.label, dates.file_modified!.label]).toEqual([
      "Content date",
      "Added to library",
      "Date modified",
    ]);
  });

  it("filters each date on its own value", () => {
    const now = Math.floor(Date.now() / 1000);
    const recent = { n: 7, unit: "days" };
    const fresh = new Date().toISOString().replace("Z", "");
    const a = row({
      file_date: now - 400 * 86400,
      file_mtime: now - 300 * 86400,
      created_at: fresh,
    });
    expect(dates.date!.test!(a, "gt", recent)).toBe(false);
    expect(dates.file_modified!.test!(a, "gt", recent)).toBe(false);
    expect(dates.added!.test!(a, "gt", recent)).toBe(true);
  });
});
