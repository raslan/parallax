import { describe, expect, it } from "vitest";
import { videoFields } from "./videoFields";
import { evaluateClauses, type Clause } from "@/hooks/useQueryBuilder";
import { catalogueToVideoFile } from "@/lib/videoFile";
import type { VideoFile } from "@/types/file";

describe("videoFields favorite", () => {
  it("matches starred rows with is, and the rest with is not", () => {
    const f = videoFields.find((x) => x.key === "favorite")!;
    const starred = { favorite: true } as VideoFile;
    const plain = { favorite: false } as VideoFile;
    expect([f.test!(starred, "eq", true), f.test!(plain, "eq", true)]).toEqual([true, false]);
    expect([f.test!(starred, "neq", true), f.test!(plain, "neq", true)]).toEqual([false, true]);
  });
});

const F = Object.fromEntries(videoFields.map((f) => [f.key, f]));

const NOW = Math.floor(Date.now() / 1000);
const DAY = 86400;
const iso = (secondsAgo: number) =>
  new Date((NOW - secondsAgo) * 1000).toISOString().replace("Z", "");

const row = (over: Partial<VideoFile>) =>
  ({ file_date: null, file_mtime: null, created_at: iso(0), ...over }) as VideoFile;

describe("videoFields dates", () => {
  it("names the three dates for what they mean", () => {
    expect([F.date!.label, F.added!.label, F.file_modified!.label]).toEqual([
      "Content date",
      "Added to library",
      "Date modified",
    ]);
  });

  it("filters each date on its own value", () => {
    const recent = { n: 7, unit: "days" };
    const v = row({
      file_date: NOW - 400 * DAY,
      file_mtime: NOW - 300 * DAY,
      created_at: iso(3600),
    });
    expect(F.date!.test!(v, "gt", recent)).toBe(false);
    expect(F.file_modified!.test!(v, "gt", recent)).toBe(false);
    expect(F.added!.test!(v, "gt", recent)).toBe(true);
  });
});

const clause = (fieldKey: string, operator: Clause["operator"], value: unknown): Clause => ({
  id: "c",
  fieldKey,
  operator,
  value,
  joinToNext: "AND",
});

describe("videoFields over catalogue rows", () => {
  const item = (extra: object) =>
    catalogueToVideoFile(
      {
        id: 1,
        kind: "video",
        library_id: 1,
        rel_path: "a.mp4",
        name: "a.mp4",
        has_thumbnail: false,
        has: [],
        missing: [],
        ...extra,
      },
      "/m",
    );

  it("filters on resolution, duration and name", () => {
    const hd = item({ width: 1920, height: 1080, duration: 60, name: "Holiday.mp4" });
    const sd = item({ width: 640, height: 480, duration: 5 });
    const test = (c: Clause, r = hd) => evaluateClauses([c], r, F, {});
    expect(test(clause("resolution", "gt", 720))).toBe(true);
    expect(test(clause("resolution", "gt", 720), sd)).toBe(false);
    expect(test(clause("duration", "lt", 30), sd)).toBe(true);
    expect(test(clause("filename", "contains", { text: "holi" }))).toBe(true);
  });

  it.each([
    ["h264", "h264"],
    ["hevc", "hevc"],
    ["av1", "av1"],
    ["vp9", "vp9"],
    ["vp8", "vp8"],
    ["mpeg4", "mpeg4"],
    ["msmpeg4v3", "mpeg4"],
    ["mpeg1video", "mpeg2"],
    ["mpeg2video", "mpeg2"],
    ["wmv3", "wmv"],
    ["vc1", "wmv"],
    ["prores", "prores"],
    ["theora", "other"],
  ])("files a %s video under one codec choice, %s", (codec, choice) => {
    const picked = F.codec!.options!.filter((o) =>
      evaluateClauses([clause("codec", "eq", o.value)], item({ codec }), F, {}),
    );
    expect(picked.map((o) => o.value)).toEqual([choice]);
  });

  it("matches a row with no codec on neither is nor is not", () => {
    expect(evaluateClauses([clause("codec", "eq", "h264")], item({}), F, {})).toBe(false);
    expect(evaluateClauses([clause("codec", "neq", "h264")], item({}), F, {})).toBe(false);
  });

  it("fails a row that lacks the value", () => {
    const bare = item({});
    expect(evaluateClauses([clause("resolution", "gt", 1)], bare, F, {})).toBe(false);
    expect(evaluateClauses([clause("duration", "lt", 99)], bare, F, {})).toBe(false);
  });
});
