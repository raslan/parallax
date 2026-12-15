import { describe, expect, it } from "vitest";
import { evaluateClauses, type Clause } from "@/hooks/useQueryBuilder";
import { videoFields } from "@/lib/videoFields";
import { toVideoItem } from "@/lib/videoRows";
import type { CatalogueRow } from "@/types/catalogue";

const fields = Object.fromEntries(videoFields.map((f) => [f.key, f]));

const item = (extra: Partial<CatalogueRow>) =>
  toVideoItem(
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

const clause = (fieldKey: string, operator: Clause["operator"], value: unknown): Clause => ({
  id: "c",
  fieldKey,
  operator,
  value,
  joinToNext: "AND",
});

describe("videoFields", () => {
  it("filters on resolution, duration and name over catalogue rows", () => {
    const hd = item({ width: 1920, height: 1080, duration: 60, name: "Holiday.mp4" });
    const sd = item({ width: 640, height: 480, duration: 5 });
    const test = (c: Clause, row = hd) => evaluateClauses([c], row, fields, {});
    expect(test(clause("resolution", "gt", 720))).toBe(true);
    expect(test(clause("resolution", "gt", 720), sd)).toBe(false);
    expect(test(clause("duration", "lt", 30), sd)).toBe(true);
    expect(test(clause("filename", "contains", { text: "holi" }))).toBe(true);
  });

  it("fails a row that lacks the value", () => {
    const bare = item({});
    expect(evaluateClauses([clause("resolution", "gt", 1)], bare, fields, {})).toBe(false);
    expect(evaluateClauses([clause("duration", "lt", 99)], bare, fields, {})).toBe(false);
  });
});
