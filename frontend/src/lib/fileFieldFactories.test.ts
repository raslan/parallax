import { describe, it, expect } from "vitest";
import type { Operator } from "@/hooks/useQueryBuilder";
import {
  bigramSimilarity,
  channelsField,
  codecField,
  createdAtSeconds,
  dateField,
  durationField,
  filenameField,
  languageField,
  nameSimilarity,
  orientationField,
  resolutionField,
  sizeField,
} from "./fileFieldFactories";

type Row = { n?: number | null; w?: number | null; h?: number | null; name?: string };
const run = (f: ReturnType<typeof durationField<Row>>, row: Row, op: Operator, v: unknown) =>
  f.test!(row, op, v);

describe("durationField", () => {
  const f = durationField<Row>((r) => r.n);
  it("compares gt / lt and never matches a missing value", () => {
    expect(f.key).toBe("duration");
    expect(run(f, { n: 40 }, "gt", 30)).toBe(true);
    expect(run(f, { n: 20 }, "gt", 30)).toBe(false);
    expect(run(f, { n: 20 }, "lt", 30)).toBe(true);
    expect(run(f, { n: null }, "lt", 30)).toBe(false);
    expect(run(f, {}, "gt", 0)).toBe(false);
  });
});

describe("dateField", () => {
  const f = dateField<Row>("file_added", "File added", (r) => r.n);
  const old = Math.floor(Date.now() / 1000) - 40 * 86400;
  it("is before / after an offset cutoff, false when missing", () => {
    expect([f.key, f.label, f.valueType]).toEqual(["file_added", "File added", "date_offset"]);
    expect(run(f, { n: old }, "lt", { n: 30, unit: "days" })).toBe(true);
    expect(run(f, { n: old }, "gt", { n: 30, unit: "days" })).toBe(false);
    expect(run(f, { n: null }, "lt", { n: 30, unit: "days" })).toBe(false);
  });
});

describe("sizeField", () => {
  const presets = [{ label: "1 GB", value: 1000 }];
  const f = sizeField<Row>((r) => (r.n ?? 0) * 1024 * 1024, { defaultValue: 7, presets });
  it("compares in MB and carries the page's default and presets", () => {
    expect([f.key, f.defaultValue, f.presets]).toEqual(["size", 7, presets]);
    expect(run(f, { n: 100 }, "gt", 50)).toBe(true);
    expect(run(f, { n: 100 }, "lt", 50)).toBe(false);
  });
});

describe("orientationField", () => {
  const f = orientationField<Row>(
    (r) => r.w,
    (r) => r.h,
  );
  it("derives landscape / portrait / square, false without both sides", () => {
    expect(run(f, { w: 1920, h: 1080 }, "eq", "landscape")).toBe(true);
    expect(run(f, { w: 1080, h: 1920 }, "eq", "portrait")).toBe(true);
    expect(run(f, { w: 720, h: 720 }, "eq", "square")).toBe(true);
    expect(run(f, { w: 720, h: 720 }, "eq", "landscape")).toBe(false);
    expect(run(f, { w: 720, h: null }, "eq", "landscape")).toBe(false);
  });
});

describe("codecField", () => {
  const choices = [
    { label: "HEVC (H.265)", value: "hevc", ids: ["hevc"] },
    { label: "PCM", value: "pcm", ids: ["pcm_"] },
  ];
  const f = codecField<Row>((r) => r.name, choices);
  const withOther = codecField<Row>(
    (r) => r.name,
    [...choices, { label: "Other", value: "other", ids: [] }],
  );

  it("offers readable names with is and is not, starting on the first choice", () => {
    expect([f.key, f.label, f.defaultValue]).toEqual(["codec", "Codec", "hevc"]);
    expect(f.operators).toEqual(["eq", "neq"]);
    expect(f.options).toEqual([
      { label: "HEVC (H.265)", value: "hevc" },
      { label: "PCM", value: "pcm" },
    ]);
  });

  it("matches the stored value whatever its case, and a whole family by prefix", () => {
    expect(run(f, { name: "HEVC" }, "eq", "hevc")).toBe(true);
    expect(run(f, { name: "HEVC" }, "neq", "hevc")).toBe(false);
    expect(run(f, { name: "pcm_s16le" }, "eq", "pcm")).toBe(true);
    expect(run(f, { name: "pcm_s16le" }, "neq", "hevc")).toBe(true);
  });

  it("matches neither operator while the codec is not known", () => {
    for (const row of [{}, { name: "" }]) {
      for (const field of [f, withOther]) {
        expect(run(field, row, "eq", "hevc")).toBe(false);
        expect(run(field, row, "neq", "hevc")).toBe(false);
      }
      expect(run(withOther, row, "eq", "other")).toBe(false);
    }
  });

  it("puts a known but unlisted codec under Other", () => {
    expect(run(withOther, { name: "theora" }, "eq", "other")).toBe(true);
    expect(run(withOther, { name: "hevc" }, "eq", "other")).toBe(false);
    expect(run(withOther, { name: "hevc" }, "neq", "other")).toBe(true);
    expect(run(f, { name: "theora" }, "neq", "hevc")).toBe(true);
  });
});

describe("resolutionField", () => {
  const f = resolutionField<Row>(
    (r) => r.w,
    (r) => r.h,
  );
  it("compares the shortest side, landscape or portrait", () => {
    expect(f.unitLabel).toBe("px short side");
    expect(run(f, { w: 1920, h: 1080 }, "lt", 1440)).toBe(true);
    expect(run(f, { w: 1920, h: 1080 }, "gt", 1080)).toBe(false);
    expect(run(f, { w: 1080, h: 1920 }, "gt", 1080)).toBe(false);
    expect(run(f, { w: 1080, h: 1920 }, "lt", 1440)).toBe(true);
    expect(run(f, { w: 1920, h: null }, "gt", 0)).toBe(false);
    expect(run(f, { w: null, h: 1080 }, "gt", 0)).toBe(false);
  });
});

describe("filenameField", () => {
  const t = (text: string, threshold?: number) => ({ text, threshold });
  const basic = filenameField<Row>((r) => r.name ?? "");
  const row = { name: "Holiday Clip.MP4" };

  it("contains / not_contains are case-insensitive over a trimmed query", () => {
    expect(run(basic, row, "contains", t(" HOLIDAY "))).toBe(true);
    expect(run(basic, row, "not_contains", t("holiday"))).toBe(false);
    expect(run(basic, row, "contains", t("   "))).toBe(true);
  });
  it("fuzzy_contains uses the bigram similarity threshold (default 40%)", () => {
    expect(run(basic, { name: "the office" }, "fuzzy_contains", t("ofice"))).toBe(true);
    expect(run(basic, { name: "the office" }, "fuzzy_contains", t("ofice", 95))).toBe(false);
  });
  it("starts_with / ends_with / eq", () => {
    expect(run(basic, row, "starts_with", t("holiday"))).toBe(true);
    expect(run(basic, row, "ends_with", t(".mp4"))).toBe(true);
    expect(run(basic, row, "eq", t("holiday clip.mp4"))).toBe(true);
    expect(run(basic, row, "eq", t("holiday"))).toBe(false);
  });
  it("regex is case-insensitive and an invalid pattern matches nothing", () => {
    expect(run(basic, row, "regex", t("^holiday\\s+clip"))).toBe(true);
    expect(() => run(basic, row, "regex", t("([unclosed"))).not.toThrow();
    expect(run(basic, row, "regex", t("([unclosed"))).toBe(false);
  });
  it("matches decomposed names against composed queries", () => {
    const nfd = { name: "카리나 직캠.mp4".normalize("NFD") };
    expect(run(basic, nfd, "contains", t("카리나"))).toBe(true);
  });
});

describe("track fields", () => {
  type Tracks = { langs?: string[] | null; codecs?: string[]; n?: number | null };
  const language = languageField<Tracks>("l", "Language", (r) => r.langs);
  const speaks = (langs: string[] | null, text: string, op: Operator = "eq") =>
    language.test!({ langs }, op, { text });

  it("finds a language by name, the start of its name, or code", () => {
    for (const typed of ["Japanese", "jap", "jpn"])
      expect(speaks(["eng", "jpn"], typed)).toBe(true);
    expect(speaks(["fre"], "en")).toBe(false);
    expect(speaks(["", "eng"], "untagged")).toBe(true);
    expect(speaks(["eng"], "")).toBe(true);
  });

  it("is not means no track has it, and an unread file matches neither", () => {
    expect(speaks(["eng", "jpn"], "english", "neq")).toBe(false);
    expect(speaks(["jpn"], "english", "neq")).toBe(true);
    expect(speaks([], "english", "neq")).toBe(true);
    expect(speaks(null, "english")).toBe(false);
    expect(speaks(null, "english", "neq")).toBe(false);
  });

  it("reads a list of codecs the same way", () => {
    const f = codecField<Tracks>(
      (r) => r.codecs,
      [
        { label: "AAC", value: "aac", ids: ["aac"] },
        { label: "Other", value: "other", ids: [] },
      ],
    );
    expect(f.test!({ codecs: ["dts", "aac"] }, "eq", "aac")).toBe(true);
    expect(f.test!({ codecs: ["dts", "aac"] }, "neq", "aac")).toBe(false);
    expect(f.test!({ codecs: ["dts"] }, "eq", "other")).toBe(true);
    expect(f.test!({ codecs: [] }, "neq", "aac")).toBe(true);
    expect(f.test!({}, "neq", "aac")).toBe(false);
  });

  it("names the channel count", () => {
    const f = channelsField<Tracks>((r) => r.n);
    expect([1, 2, 6].map((n) => f.test!({ n }, "eq", "surround"))).toEqual([false, false, true]);
    expect(f.test!({ n: 1 }, "neq", "stereo")).toBe(true);
    expect(f.test!({ n: null }, "neq", "stereo")).toBe(false);
  });
});

describe("bigramSimilarity", () => {
  it("an empty needle matches anything (returns 1)", () => {
    expect(bigramSimilarity("anything", "")).toBe(1);
  });

  it("sub-2-char needle falls back to substring containment", () => {
    expect(bigramSimilarity("abc", "b")).toBe(1);
    expect(bigramSimilarity("abc", "z")).toBe(0);
  });

  it("identical strings score 1", () => {
    expect(bigramSimilarity("Breaking Bad", "breaking bad")).toBe(1);
  });

  it("no shared bigrams score 0", () => {
    expect(bigramSimilarity("abcd", "wxyz")).toBe(0);
  });

  it("partial overlap lands strictly between 0 and 1", () => {
    const score = bigramSimilarity("the office", "office");
    expect(score).toBeGreaterThan(0);
    expect(score).toBeLessThan(1);
  });
});

describe("nameSimilarity", () => {
  it.each([
    ["Beach Day.mp4", "beach_day.mkv", 1],
    ["birthday-party.jpg", "Party.Birthday.jpg", 1],
    ["holiday.jpg", "holiday_2.jpg", 2 / 3],
    ["IMG_1234.jpg", "IMG_1235.jpg", 0.5],
    ["garden.jpg", "harbor.jpg", 0],
    ["a a b.txt", "a b b.txt", 2 / 3],
    ["___.jpg", "---.jpg", 0],
  ])("%s vs %s", (a, b, score) => {
    expect(nameSimilarity(a, b)).toBeCloseTo(score);
  });
});

describe("createdAtSeconds", () => {
  it("reads the server's zone-less timestamp as UTC seconds", () => {
    expect(createdAtSeconds({ created_at: "2026-01-02T03:04:05" })).toBe(
      Date.UTC(2026, 0, 2, 3, 4, 5) / 1000,
    );
  });
});
