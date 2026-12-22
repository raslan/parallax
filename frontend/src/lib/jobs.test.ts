import { describe, expect, it } from "vitest";
import { jobLabel, newlyCompleted } from "./jobs";
import type { Job } from "@/types/job";

function job(p: Partial<Job>): Job {
  return {
    id: 1,
    type: "compress",
    status: "completed",
    library_id: null,
    progress: 100,
    total_files: 0,
    processed_files: 0,
    current_file: null,
    error: null,
    settings: null,
    created_at: "",
    started_at: null,
    finished_at: null,
    ...p,
  };
}

describe("jobLabel", () => {
  it("maps known types and falls back to the raw type", () => {
    expect(jobLabel("audio_toolbox")).toBe("Audio Toolbox");
    expect(jobLabel("something_new")).toBe("something_new");
  });

  it("labels image upscale jobs", () => {
    expect(jobLabel("image_upscale")).toBe("Image Upscale");
  });

  it("labels image compress jobs", () => {
    expect(jobLabel("image_compress")).toBe("Image Compress");
  });

  it("labels audio track jobs", () => {
    expect(jobLabel("audio_tracks")).toBe("Audio tracks");
  });

  it("labels folder merge jobs", () => {
    expect(jobLabel("folder_merge")).toBe("Folder merge");
  });

  it("labels the Observatory jobs", () => {
    expect(jobLabel("observatory_scan")).toBe("Observatory scan");
    expect(jobLabel("observatory_peaks")).toBe("Observatory waveforms");
  });

  it("tells an Observatory refresh apart from a scan by the job's settings", () => {
    expect(jobLabel("observatory_scan", '{"root_id":1,"refresh":true}')).toBe(
      "Observatory refresh",
    );
    expect(jobLabel("observatory_scan", '{"root_id":1}')).toBe("Observatory scan");
    expect(jobLabel("observatory_scan", "not json")).toBe("Observatory scan");
    expect(jobLabel("observatory_scan", null)).toBe("Observatory scan");
  });
});

describe("newlyCompleted", () => {
  it("returns jobs that were running and are now completed", () => {
    const prev = new Map([[1, "running"]]);
    expect(newlyCompleted(prev, [job({ id: 1 })]).map((j) => j.id)).toEqual([1]);
  });

  it("also counts a pending job that completed", () => {
    const prev = new Map([[1, "pending"]]);
    expect(newlyCompleted(prev, [job({ id: 1 })])).toHaveLength(1);
  });

  it("ignores jobs not previously seen, so the first load never replays history", () => {
    expect(newlyCompleted(new Map(), [job({ id: 1 })])).toEqual([]);
  });

  it("ignores jobs that were already finished, failed or cancelled", () => {
    const prev = new Map([
      [1, "completed"],
      [2, "running"],
      [3, "running"],
    ]);
    const jobs = [
      job({ id: 1 }),
      job({ id: 2, status: "failed" }),
      job({ id: 3, status: "cancelled" }),
    ];
    expect(newlyCompleted(prev, jobs)).toEqual([]);
  });

  it("stays quiet for Observatory waveform jobs", () => {
    const prev = new Map([[1, "running"]]);
    expect(newlyCompleted(prev, [job({ id: 1, type: "observatory_peaks" })])).toEqual([]);
  });

  it("stays quiet for background thumbnail jobs", () => {
    const prev = new Map([[1, "running"]]);
    expect(newlyCompleted(prev, [job({ id: 1, type: "thumbnail_warm" })])).toEqual([]);
  });
});

describe("jobLabel for the subtitle search job", () => {
  it("is called Subtitle search", () => {
    expect(jobLabel("subtitle_search")).toBe("Subtitle search");
  });
});
