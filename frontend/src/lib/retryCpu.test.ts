import { describe, expect, it } from "vitest";
import { canRetryCpu, gpuFailedPaths } from "./retryCpu";
import type { Job } from "@/types/job";

const base = {
  id: 1,
  type: "compress",
  status: "completed",
  library_id: 1,
  progress: 100,
  total_files: 3,
  processed_files: 3,
  current_file: null,
  error: null,
  settings: null,
  created_at: "",
  started_at: null,
  finished_at: null,
} satisfies Job;

describe("retryCpu", () => {
  it("reads the failed paths from settings", () => {
    const job = { ...base, settings: JSON.stringify({ gpu_failed: ["/a.mkv"] }) };
    expect(gpuFailedPaths(job)).toEqual(["/a.mkv"]);
    expect(canRetryCpu(job)).toBe(true);
  });

  it("tolerates junk settings", () => {
    for (const settings of [null, "", "not json", "[]", JSON.stringify({ gpu_failed: 3 })]) {
      expect(gpuFailedPaths({ ...base, settings })).toEqual([]);
      expect(canRetryCpu({ ...base, settings })).toBe(false);
    }
  });

  it("drops non-string entries", () => {
    const job = { ...base, settings: JSON.stringify({ gpu_failed: ["/a.mkv", 3, null, ""] }) };
    expect(gpuFailedPaths(job)).toEqual(["/a.mkv"]);
  });

  it("also offers the retry for a failed splice job", () => {
    expect(canRetryCpu({ ...base, status: "failed", error: "GPU encode failed: boom" })).toBe(true);
    expect(canRetryCpu({ ...base, status: "failed", error: "other" })).toBe(false);
  });

  it("is false for a missing job", () => {
    expect(canRetryCpu(null)).toBe(false);
    expect(canRetryCpu(undefined)).toBe(false);
  });
});
