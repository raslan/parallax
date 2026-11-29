import { describe, expect, it } from "vitest";
import { cleanupFields } from "./cleanupFields";
import type { VideoFile } from "@/types/file";

const F = Object.fromEntries(cleanupFields.map((f) => [f.key, f]));

const NOW = Math.floor(Date.now() / 1000);
const DAY = 86400;
const iso = (secondsAgo: number) =>
  new Date((NOW - secondsAgo) * 1000).toISOString().replace("Z", "");

const row = (over: Partial<VideoFile>) =>
  ({ file_date: null, file_mtime: null, created_at: iso(0), ...over }) as VideoFile;

describe("cleanupFields dates", () => {
  it("names the three dates for what they mean", () => {
    expect([F.date!.label, F.added!.label, F.file_modified!.label]).toEqual([
      "Content date",
      "Added to library",
      "Date modified",
    ]);
  });

  it("filters each date on its own value", () => {
    const recent = { n: 7, unit: "days" };
    // An old video, freshly added: old content date, recent scan, old file date.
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
