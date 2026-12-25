import { describe, expect, it } from "vitest";
import { audioFields } from "./audioFields";
import { audioEntryFields, fieldsFor, nameMatches, type Heavy } from "./observatoryFields";
import type { CatalogueRow } from "@/types/catalogue";
import type { ObsEntry } from "@/types/observatory";

const NONE: Heavy = new Map();
const keys = (fields: { key: string }[]) => fields.map((f) => f.key);

function entry(over: Partial<CatalogueRow> = {}): ObsEntry {
  const row: CatalogueRow = {
    id: 1,
    kind: "image",
    library_id: 1,
    rel_path: "a/x.jpg",
    name: "x.jpg",
    size: 1024 * 1024,
    width: 4000,
    height: 3000,
    has_thumbnail: false,
    has: [],
    missing: [],
    ...over,
  };
  return {
    relPath: row.rel_path,
    name: row.name,
    kind: row.kind,
    size: row.size ?? 0,
    mtime: row.mtime ?? 0,
    width: row.width ?? null,
    height: row.height ?? null,
    duration: row.duration ?? null,
    orientation: row.orientation ?? null,
    takenAt: row.taken_at ?? null,
    missing: false,
    favorite: false,
    row,
  };
}

const field = (kind: "all" | "image" | "video", key: string, heavy: Heavy = NONE) =>
  fieldsFor(kind, heavy).find((f) => f.key === key)!;

describe("fieldsFor", () => {
  it("offers all kinds only what photos and videos share", () => {
    expect(keys(fieldsFor("all", NONE)).sort()).toEqual(
      [
        "added",
        "date",
        "extension",
        "favorite",
        "file_modified",
        "filename",
        "orientation",
        "resolution",
        "size",
      ].sort(),
    );
  });

  it("reads the entry's star", () => {
    for (const kind of ["all", "image", "video"] as const) {
      const f = field(kind, "favorite");
      const media = kind === "video" ? "video" : "image";
      const starred = { ...entry({ kind: media }), favorite: true };
      expect(f.test!(starred, "eq", true)).toBe(true);
      expect(f.test!(starred, "neq", true)).toBe(false);
      expect(f.test!(entry({ kind: media }), "neq", true)).toBe(true);
    }
    const audio = audioEntryFields.find((f) => f.key === "favorite")!;
    expect(audio.test!({ ...entry({ kind: "audio" }), favorite: true }, "eq", true)).toBe(true);
  });

  it("adds the video fields for videos", () => {
    const video = keys(fieldsFor("video", NONE));
    expect(video).toEqual(expect.arrayContaining(["duration", "fps", "size", "resolution"]));
    expect(video.some((k) => k.startsWith("label:"))).toBe(false);
  });

  it("adds the image fields for photos, content detections and scan status among them", () => {
    const image = keys(fieldsFor("image", NONE));
    expect(image).toEqual(
      expect.arrayContaining(["status", "detections", "no_detections", "label:FACE_FEMALE"]),
    );
    expect(image).not.toContain("duration");
  });

  it("judges a shared field by the kind of each entry", () => {
    const size = field("all", "size");
    const photo = entry({ kind: "image", size: 30 * 1024 * 1024 });
    const clip = entry({ kind: "video", size: 30 * 1024 * 1024, duration: 10 });
    expect(size.test!(photo, "gt", 20)).toBe(true);
    expect(size.test!(clip, "gt", 20)).toBe(true);
    expect(size.test!(clip, "gt", 40)).toBe(false);
  });

  it("filters videos on the codec of their catalogue row", () => {
    const codec = field("video", "codec");
    const hevc = entry({ kind: "video", codec: "hevc" });
    expect(codec.options!.map((o) => o.label)).toContain("HEVC (H.265)");
    expect(codec.test!(hevc, "eq", "hevc")).toBe(true);
    expect(codec.test!(hevc, "neq", "hevc")).toBe(false);
    expect(codec.test!(hevc, "neq", "h264")).toBe(true);
    expect(codec.test!({ ...hevc, row: null }, "neq", "h264")).toBe(false);
  });

  it("filters videos on the tracks their catalogue row sums up", () => {
    const film = entry({
      kind: "video",
      audio_count: 2,
      audio_langs: ["eng", "jpn"],
      audio_codecs: ["aac", "ac3"],
      channels: 6,
      sub_langs: ["fre"],
    });
    expect(field("video", "audio_language").test!(film, "eq", { text: "Japanese" })).toBe(true);
    expect(field("video", "audio_codec").test!(film, "eq", "ac3")).toBe(true);
    expect(field("video", "audio_tracks").test!(film, "gt", 1)).toBe(true);
    expect(field("video", "channels").test!(film, "eq", "surround")).toBe(true);
    expect(field("video", "subtitle_language").test!(film, "neq", { text: "english" })).toBe(true);
  });

  it("filters photos on the format of their catalogue row", () => {
    const format = field("image", "format");
    expect(format.test!(entry({ codec: "heic" }), "eq", "heic")).toBe(true);
    expect(format.test!(entry({ codec: "jpg" }), "neq", "heic")).toBe(true);
    expect(format.test!(entry(), "neq", "heic")).toBe(false);
  });

  it("fails every test for an entry with no row, like a file with no value", () => {
    const gone = { ...entry(), row: null };
    expect(field("video", "size").test!(gone, "lt", 1000000)).toBe(false);
  });

  it("still reads the star of a gone file, which has no row", () => {
    const gone = { ...entry(), row: null, favorite: true };
    const audio = audioEntryFields.find((f) => f.key === "favorite")!;
    for (const f of [field("all", "favorite"), field("image", "favorite"), audio]) {
      expect(f.test!(gone, "eq", true)).toBe(true);
      expect(f.test!(gone, "neq", true)).toBe(false);
    }
  });

  it("filters photos on content detections once they are loaded", () => {
    const heavy: Heavy = new Map([
      [1, { id: 1, detections: [{ label: "FACE_FEMALE", confidence: 0.9 }] }],
    ]);
    const label = field("image", "label:FACE_FEMALE", heavy);
    const scanned = entry({ has: ["detections"] });

    expect(label.test!(scanned, "gte", 70)).toBe(true);
    expect(field("image", "label:FACE_FEMALE", NONE).test!(scanned, "gte", 70)).toBe(false);
    expect(label.test!(entry({ id: 2 }), "gte", 70)).toBe(false);
    expect(label.needs).toBe("detections");
  });

  it("reads the stored size as the displayed one, never swapping it again", () => {
    const orientation = field("image", "orientation");
    const upright = entry({ orientation: 6, width: 3000, height: 4000 });
    expect(orientation.test!(upright, "eq", "portrait")).toBe(true);
    expect(orientation.test!(upright, "eq", "landscape")).toBe(false);
  });

  it("names the dates for what they mean, and judges a photo with no date by its modified time", () => {
    const labels = fieldsFor("image", NONE)
      .filter((f) => ["date", "added", "file_modified"].includes(f.key))
      .map((f) => f.label);
    expect(labels).toEqual(["Content date", "Added to library", "Date modified"]);
    const now = Date.now() / 1000;
    const recent = { n: 7, unit: "days" };
    expect(field("image", "date").test!(entry({ mtime: now - 86400 }), "gt", recent)).toBe(true);
  });

  it("matches names after NFC normalisation", () => {
    expect(
      field("video", "filename").test!(entry({ name: "café.mp4" }), "contains", { text: "café" }),
    ).toBe(true);
  });
});

describe("audioEntryFields", () => {
  const A = Object.fromEntries(audioEntryFields.map((f) => [f.key, f]));
  const rec = (over: Partial<CatalogueRow> = {}) =>
    entry({ kind: "audio", name: "Rain on tin roof.flac", duration: 90, ...over });

  it("offers everything Parallax's audio pages do", () => {
    expect(keys(audioEntryFields)).toEqual(keys(audioFields));
    expect(A.channels!.test!(rec({ channels: 1 }), "eq", "mono")).toBe(true);
    expect(A.sample_rate!.test!(rec({ sample_rate: 96000 }), "gt", 48)).toBe(true);
  });

  it("filters on the codec of the catalogue row", () => {
    expect(A.codec!.test!(rec({ codec: "pcm_s16le" }), "eq", "pcm")).toBe(true);
    expect(A.codec!.test!(rec({ codec: "flac" }), "neq", "pcm")).toBe(true);
    expect(A.codec!.test!(rec(), "neq", "pcm")).toBe(false);
  });

  it("filters by name, length and modified date", () => {
    expect(A.filename!.test!(rec(), "contains", { text: "tin roof" })).toBe(true);
    expect(A.filename!.test!(rec(), "not_contains", { text: "tin roof" })).toBe(false);
    expect(A.duration!.test!(rec({ duration: 90 }), "gt", 60)).toBe(true);
    const now = Date.now() / 1000;
    expect(A.file_modified!.test!(rec({ mtime: now - 86400 }), "gt", { n: 7, unit: "days" })).toBe(
      true,
    );
    expect(
      A.file_modified!.test!(rec({ mtime: now - 86400 * 30 }), "gt", { n: 7, unit: "days" }),
    ).toBe(false);
  });
});

describe("nameMatches", () => {
  it("matches a part of the name, ignoring case and surrounding space", () => {
    expect(nameMatches("Forest at Dawn.WAV", "  dawn ")).toBe(true);
    expect(nameMatches("Forest at Dawn.WAV", "wav")).toBe(true);
    expect(nameMatches("Forest at Dawn.WAV", "rain")).toBe(false);
  });

  it("an empty or blank query matches everything", () => {
    expect(nameMatches("a.mp3", "")).toBe(true);
    expect(nameMatches("a.mp3", "   ")).toBe(true);
  });

  it("treats composed and decomposed accents as the same name", () => {
    expect(nameMatches("café.mp3", "café")).toBe(true);
    expect(nameMatches("café.mp3", "café")).toBe(true);
  });
});
