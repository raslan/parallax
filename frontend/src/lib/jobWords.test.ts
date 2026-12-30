import { describe, expect, it } from "vitest";
import { JOB_TYPES } from "@/lib/jobs";
import { jobWords } from "@/lib/jobWords";
import type { Job } from "@/types/job";

const job = (over: Partial<Job>): Job => ({
  id: 1,
  type: "compress",
  status: "running",
  library_id: 1,
  progress: 0,
  total_files: 0,
  processed_files: 0,
  current_file: null,
  error: null,
  settings: null,
  created_at: "",
  started_at: null,
  finished_at: null,
  ...over,
});

describe("jobWords", () => {
  it("counts the file being worked on", () => {
    expect(jobWords([job({ total_files: 12, processed_files: 2 })])).toEqual({
      long: "Compressing 3 of 12",
      short: "3 of 12",
    });
    // Between the last file and the end of the job.
    expect(jobWords([job({ total_files: 12, processed_files: 12 })])?.short).toBe("12 of 12");
  });

  it("gives a percentage where files say nothing", () => {
    expect(jobWords([job({ type: "scan", progress: 40.4 })])).toEqual({
      long: "Scanning, 40%",
      short: "40%",
    });
    expect(jobWords([job({ total_files: 1, progress: 7 })])?.long).toBe("Compressing, 7%");
  });

  it("counts several jobs, and adds the ones that wait", () => {
    const waiting = job({ id: 3, status: "pending" });
    expect(jobWords([job({}), job({ id: 2 })])).toEqual({
      long: "2 jobs running",
      short: "2 jobs",
    });
    expect(jobWords([job({ total_files: 4 }), waiting, waiting])?.long).toBe(
      "Compressing 1 of 4, 2 waiting",
    );
    expect(jobWords([waiting])).toEqual({ long: "1 job waiting", short: "1 waiting" });
  });

  it("says nothing when nothing runs", () => {
    expect(jobWords([])).toBeNull();
    expect(jobWords([job({ status: "completed" }), job({ status: "failed" })])).toBeNull();
  });

  it("has a verb for every job type", () => {
    for (const type of JOB_TYPES.filter((t) => t !== "delete")) {
      expect(jobWords([job({ type })])?.long, type).toMatch(/ing\b/);
    }
  });
});
