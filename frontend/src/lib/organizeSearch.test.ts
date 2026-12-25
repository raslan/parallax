import { describe, it, expect } from "vitest";
import { evaluateClauses, type Clause, type FieldDef } from "@/hooks/useQueryBuilder";
import type { FileDetails, OrganizeFile, OrganizeTagInfo } from "@/types/organize";
import { audioFields } from "./audioFields";
import { imageFields } from "./imageFields";
import { videoFields } from "./videoFields";
import { organizeFields } from "./organizeSearch";

type Row = OrganizeFile & { details?: FileDetails | null; tags?: OrganizeTagInfo | null };

const byKey = Object.fromEntries(organizeFields.map((f) => [f.key, f])) as Record<
  string,
  FieldDef<Row>
>;

function row(over: Partial<Row> = {}): Row {
  return {
    name: "Holiday Clip.MP4",
    path: "/r/Holiday Clip.MP4",
    kind: "video",
    size: 100 * 1024 * 1024,
    mtime: 1_700_000_000,
    ...over,
  };
}

const details = (over: Partial<FileDetails> = {}): FileDetails => ({
  duration: 120,
  width: 1920,
  height: 1080,
  codec: "h264",
  bitrate: 5_000_000,
  ...over,
});

function run(key: string, operator: Clause["operator"], value: unknown, r: Row) {
  const clause: Clause = { id: "c", fieldKey: key, operator, value, joinToNext: "AND" };
  return evaluateClauses([clause], r, byKey, {});
}

const text = (t: string) => ({ text: t });

describe("organizeFields keys", () => {
  it("offers what the library pages do, less what only a library or a detector knows", () => {
    const own = new Set(organizeFields.map((f) => f.label));
    const missing = [...videoFields, ...audioFields, ...imageFields]
      .filter((f) => f.category !== "label" && !own.has(f.label))
      .map((f) => f.label);
    expect([...new Set(missing)]).toEqual([
      "Added to library",
      "Observatory favorite",
      "Live Photo",
      "Scan status",
    ]);
  });
  it("puts the tag fields last, under their own heading", () => {
    const groups = organizeFields.map((f) => f.group);
    const first = groups.indexOf("Tags");
    expect(groups.slice(0, first).every((g) => g === undefined)).toBe(true);
    expect(groups.slice(first).every((g) => g === "Tags")).toBe(true);
  });
});

describe("orientation field", () => {
  it("derives landscape / portrait / square from the probed size", () => {
    const of = (width: number, height: number) => row({ details: details({ width, height }) });
    expect(run("orientation", "eq", "landscape", of(1920, 1080))).toBe(true);
    expect(run("orientation", "eq", "portrait", of(1920, 1080))).toBe(false);
    expect(run("orientation", "eq", "portrait", of(1080, 1920))).toBe(true);
    expect(run("orientation", "eq", "square", of(720, 720))).toBe(true);
    expect(run("orientation", "eq", "landscape", of(720, 720))).toBe(false);
  });
  it("is false without details or dimensions", () => {
    expect(run("orientation", "eq", "landscape", row())).toBe(false);
    expect(run("orientation", "eq", "landscape", row({ details: null }))).toBe(false);
    const noH = row({ details: details({ height: null }) });
    expect(run("orientation", "eq", "landscape", noH)).toBe(false);
  });
});

describe("name field", () => {
  it("contains is case-insensitive", () => {
    expect(run("name", "contains", text("holiday"), row())).toBe(true);
    expect(run("name", "contains", text("nope"), row())).toBe(false);
  });
  it("trims the query like Cleanup's filename field", () => {
    expect(run("name", "contains", text("  holiday  "), row())).toBe(true);
    expect(run("name", "eq", text(" holiday clip.mp4 "), row())).toBe(true);
  });
  it("fuzzy_contains uses the shared bigram similarity", () => {
    expect(run("name", "fuzzy_contains", text("holidy clip"), row())).toBe(true);
    expect(run("name", "fuzzy_contains", { text: "holidy clip", threshold: 99 }, row())).toBe(
      false,
    );
    expect(run("name", "fuzzy_contains", text("zzzz"), row())).toBe(false);
  });
  it("not_contains negates", () => {
    expect(run("name", "not_contains", text("holiday"), row())).toBe(false);
    expect(run("name", "not_contains", text("nope"), row())).toBe(true);
  });
  it("starts_with / ends_with", () => {
    expect(run("name", "starts_with", text("HOLIDAY"), row())).toBe(true);
    expect(run("name", "starts_with", text("clip"), row())).toBe(false);
    expect(run("name", "ends_with", text(".mp4"), row())).toBe(true);
    expect(run("name", "ends_with", text("holiday"), row())).toBe(false);
  });
  it("eq matches the whole name case-insensitively", () => {
    expect(run("name", "eq", text("holiday clip.mp4"), row())).toBe(true);
    expect(run("name", "eq", text("holiday clip"), row())).toBe(false);
  });
  it("regex matches case-insensitively", () => {
    expect(run("name", "regex", text("^holiday\\s+clip"), row())).toBe(true);
    expect(run("name", "regex", text("^clip"), row())).toBe(false);
  });
  it("invalid regex matches nothing and never throws", () => {
    expect(() => run("name", "regex", text("([unclosed"), row())).not.toThrow();
    expect(run("name", "regex", text("([unclosed"), row())).toBe(false);
  });
  it("matches decomposed Hangul names against composed queries and back", () => {
    const nfd = row({ name: "카리나 직캠.mp4".normalize("NFD") });
    const nfc = row({ name: "카리나 직캠.mp4" });
    expect(run("name", "contains", text("카리나"), nfd)).toBe(true);
    expect(run("name", "starts_with", text("카리나"), nfd)).toBe(true);
    expect(run("name", "contains", text("카리나".normalize("NFD")), nfc)).toBe(true);
    expect(run("name", "eq", text("카리나 직캠.mp4"), nfd)).toBe(true);
    expect(run("name", "regex", text("^카리나"), nfd)).toBe(true);
  });
  it("handles unicode names", () => {
    const r = row({ name: "에스파 카리나 직캠.mp4" });
    expect(run("name", "contains", text("카리나"), r)).toBe(true);
    expect(run("name", "starts_with", text("에스파"), r)).toBe(true);
    expect(run("name", "regex", text("카리나.*직캠"), r)).toBe(true);
    expect(run("name", "contains", text("윈터"), r)).toBe(false);
  });
});

describe("extension and kind", () => {
  it("extension eq ignores case and leading dot", () => {
    expect(run("extension", "eq", text("mp4"), row())).toBe(true);
    expect(run("extension", "eq", text(".MP4"), row())).toBe(true);
    expect(run("extension", "eq", text("mkv"), row())).toBe(false);
    expect(run("extension", "neq", text("mkv"), row())).toBe(true);
  });
  it("extension of a file with no dot is empty", () => {
    expect(run("extension", "eq", text("README"), row({ name: "README" }))).toBe(false);
  });
  it("kind eq / neq", () => {
    expect(run("kind", "eq", "video", row())).toBe(true);
    expect(run("kind", "eq", "image", row())).toBe(false);
    expect(run("kind", "neq", "image", row())).toBe(true);
  });
});

describe("numeric fields", () => {
  it("size is compared in MB", () => {
    expect(run("size", "gt", 50, row())).toBe(true);
    expect(run("size", "lt", 50, row())).toBe(false);
  });
  it("file added (mtime) compares against an offset cutoff", () => {
    const old = row({ mtime: 1 });
    expect(run("file_modified", "lt", { n: 30, unit: "days" }, old)).toBe(true);
    expect(run("file_modified", "gt", { n: 30, unit: "days" }, old)).toBe(false);
  });
});

describe("enriched fields", () => {
  it("return false when details are missing", () => {
    for (const [key, op, val] of [
      ["duration", "gt", 1],
      ["duration", "lt", 1000],
      ["resolution", "gt", 1],
      ["resolution", "lt", 99999],
      ["codec", "eq", "h264"],
      ["codec", "neq", "hevc"],
      ["bitrate", "gt", 1],
      ["channels", "neq", "mono"],
      ["audio_language", "neq", text("english")],
      ["date", "lt", { n: 1, unit: "days" }],
    ] as const) {
      expect(run(key, op, val, row())).toBe(false);
      expect(run(key, op, val, row({ details: null }))).toBe(false);
    }
  });
  it("return false when the specific detail is null", () => {
    const r = row({
      details: details({ duration: null, height: null, codec: null, bitrate: null }),
    });
    expect(run("duration", "gt", 1, r)).toBe(false);
    expect(run("resolution", "gt", 1, r)).toBe(false);
    expect(run("codec", "neq", "hevc", r)).toBe(false);
    expect(run("bitrate", "gt", 1, r)).toBe(false);
  });
  it("compare when details exist", () => {
    const r = row({ details: details() });
    expect(run("duration", "gt", 60, r)).toBe(true);
    expect(run("duration", "lt", 60, r)).toBe(false);
    expect(run("resolution", "lt", 1440, r)).toBe(true);
    expect(run("resolution", "gt", 1080, r)).toBe(false);
    expect(run("codec", "eq", "h264", r)).toBe(true);
    expect(run("codec", "neq", "hevc", r)).toBe(true);
    expect(run("bitrate", "gt", 4000, r)).toBe(true);
    expect(run("bitrate", "lt", 4000, r)).toBe(false);
  });
  it("matches images, whose details carry only dimensions and a format", () => {
    const img = row({
      name: "photo.jpg",
      kind: "image",
      details: { duration: null, width: 4000, height: 3000, codec: "jpeg", bitrate: null },
    });
    expect(run("resolution", "gt", 2160, img)).toBe(true);
    expect(run("resolution", "lt", 2160, img)).toBe(false);
    expect(run("orientation", "eq", "landscape", img)).toBe(true);
    expect(run("orientation", "eq", "portrait", img)).toBe(false);
    expect(run("format", "eq", "jpeg", img)).toBe(true);
    expect(run("codec", "neq", "h264", img)).toBe(false);
    expect(run("duration", "gt", 0, img)).toBe(false);
    expect(run("bitrate", "gt", 0, img)).toBe(false);
  });
  it("reads a video's tracks and an audio file's own sound with the same filters", () => {
    const track = { index: 1, title: null, default: true, layout: null, bitrate: null };
    const film = row({
      details: details({
        audio_tracks: [
          { ...track, codec: "ac3", language: "eng", channels: 6, sample_rate: 48000 },
          { ...track, codec: "aac", language: "und", channels: 2, sample_rate: 48000 },
        ],
        subtitle_langs: ["jpn", null],
      }),
    });
    const talk = row({
      name: "talk.mp3",
      kind: "audio",
      details: details({ codec: "mp3", channels: 1, sample_rate: 22050 }),
    });
    expect(run("audio_codec", "eq", "ac3", film)).toBe(true);
    expect(run("audio_codec", "eq", "mp3", talk)).toBe(true);
    expect(run("codec", "eq", "mp3", talk)).toBe(false);
    expect(run("channels", "eq", "surround", film)).toBe(true);
    expect(run("channels", "eq", "mono", talk)).toBe(true);
    expect(run("sample_rate", "lt", 44.1, talk)).toBe(true);
    expect(run("audio_language", "eq", text("untagged"), film)).toBe(true);
    expect(run("subtitle_language", "eq", text("japanese"), film)).toBe(true);
    expect(run("audio_tracks", "gt", 1, film)).toBe(true);
  });
  it("resolution compares the shortest side, the same as Cleanup", () => {
    const r = row({ details: details({ width: 1080, height: 1920 }) });
    expect(run("resolution", "gt", 1440, r)).toBe(false);
    expect(run("resolution", "lt", 1440, r)).toBe(true);
  });
});

describe("tag fields", () => {
  const tagged = (fields: Record<string, string>): Row =>
    row({ tags: { fields, raw: fields, streams: [], truncated: false } });

  it("contains matches a loaded value case-insensitively", () => {
    const r = tagged({ description: "Live at #Lolla Berlin" });
    expect(run("tag_description", "contains", text("#lolla"), r)).toBe(true);
    expect(run("tag_description", "contains", text("paris"), r)).toBe(false);
    expect(run("tag_description", "eq", text("live at #lolla berlin"), r)).toBe(true);
    expect(run("tag_description", "neq", text("live at #lolla berlin"), r)).toBe(false);
  });

  it("is false until the file's tags have loaded, whatever the operator", () => {
    const unloaded = row();
    expect(run("tag_description", "contains", text("x"), unloaded)).toBe(false);
    expect(run("tag_description", "not_contains", text("x"), unloaded)).toBe(false);
    expect(run("tag_description", "contains", text(""), unloaded)).toBe(false);
  });

  it("a file with no tags (loaded as null) reads as an empty value", () => {
    const none = row({ tags: null });
    expect(run("tag_title", "contains", text("x"), none)).toBe(false);
    expect(run("tag_title", "not_contains", text("x"), none)).toBe(true);
  });

  it("an empty query matches every loaded file, like the other text fields", () => {
    expect(run("tag_artist", "contains", text(""), tagged({}))).toBe(true);
    expect(run("tag_artist", "contains", text("  "), tagged({ artist: "A" }))).toBe(true);
  });

  it("never matches a file that cannot carry tags, whatever the operator", () => {
    const notes = row({ name: "notes.txt", kind: "other", tags: null });
    expect(run("tag_missing", "eq", "title", notes)).toBe(false);
    expect(run("tag_missing", "neq", "title", notes)).toBe(false);
    expect(run("tag_title", "not_contains", text("x"), notes)).toBe(false);
  });

  it("missing tag selects loaded files without that tag, not unloaded ones", () => {
    expect(run("tag_missing", "eq", "title", tagged({}))).toBe(true);
    expect(run("tag_missing", "eq", "title", row({ tags: null }))).toBe(true);
    expect(run("tag_missing", "eq", "title", tagged({ title: "x" }))).toBe(false);
    expect(run("tag_missing", "eq", "title", row())).toBe(false);
    expect(run("tag_missing", "neq", "title", tagged({ title: "x" }))).toBe(true);
    expect(run("tag_missing", "neq", "title", tagged({}))).toBe(false);
    expect(run("tag_missing", "neq", "title", row())).toBe(false);
  });
});
