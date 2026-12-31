import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  busyFileIds,
  endedJobIds,
  fileJobOf,
  followJobs,
  forgetFileJob,
  jobHasFileErrors,
  resetJobFiles,
  subscribeJobFiles,
} from "@/lib/jobFilesStore";
import type { Job } from "@/types/job";
import type { JobFile, JobFiles } from "@/types/jobFile";

const job = (over: Partial<Job> = {}): Job => ({
  id: 1,
  type: "compress",
  status: "running",
  library_id: 1,
  progress: 0,
  total_files: 2,
  processed_files: 0,
  current_file: null,
  error: null,
  settings: '{"keep_original": true}',
  created_at: "",
  started_at: null,
  finished_at: null,
  ...over,
});
const file = (over: Partial<JobFile> = {}): JobFile => ({
  id: 1,
  path: "/m/a.avi",
  state: "queued",
  size: 100,
  codec: "h264",
  result_path: null,
  result_size: null,
  error: null,
  ...over,
});
const second = file({ id: 2, path: "/m/b.mp4" });

let server: JobFiles;
const read = vi.fn(() => Promise.resolve(server));
const onEnd = vi.fn();
const follow = async (...jobs: Job[]) => {
  followJobs(jobs, read, onEnd);
  await vi.runAllTimersAsync();
};
const phaseOf = (id: number, path: string) => fileJobOf("video", id, path)?.phase;

beforeEach(() => {
  vi.useFakeTimers();
  resetJobFiles();
  read.mockClear();
  onEnd.mockClear();
  server = { kind: "video", files: [file(), second] };
});
afterEach(() => vi.useRealTimers());

describe("the files of the visit's jobs", () => {
  it("are queued, then running with a figure, then done", async () => {
    await follow(job({ status: "pending" }));
    expect(phaseOf(1, "/m/a.avi")).toBe("queued");
    expect([...busyFileIds("video")]).toEqual([1, 2]);
    expect(busyFileIds("audio").size).toBe(0);

    await follow(job({ file_progress: { "1": 0.4 } }));
    expect(fileJobOf("video", 1, "/m/a.avi")).toMatchObject({ phase: "running", progress: 0.4 });
    expect(phaseOf(2, "/m/b.mp4")).toBe("queued");

    server.files = [
      file({ state: "done", result_path: "/m/a.mkv", result_size: 40 }),
      { ...second, state: "running" },
    ];
    await follow(job({ processed_files: 1, file_progress: { "2": 0.1 } }));
    expect(fileJobOf("video", 1, "/m/a.avi")).toMatchObject({
      phase: "done",
      before: { size: 100, codec: "h264" },
      after: { size: 40 },
      undoable: true,
    });
    expect([...busyFileIds("video")]).toEqual([2]);
  });

  it("keep their result under the new name and id a new extension brings", async () => {
    await follow(job());
    server.files = [file({ state: "done", result_path: "/m/a.mkv", result_size: 40 })];
    await follow(job({ status: "completed" }));
    expect(phaseOf(77, "/m/a.mkv")).toBe("done");
    expect(busyFileIds("video").size).toBe(0);
    expect(onEnd).toHaveBeenCalledWith(1);
    expect(endedJobIds()).toEqual([1]);
  });

  it("keep the last figure until the result is read", async () => {
    await follow(job({ file_progress: { "1": 0.9 } }));
    followJobs([job({ file_progress: { "2": 0 } })], read, onEnd);
    expect(fileJobOf("video", 1, "/m/a.avi")).toMatchObject({ phase: "running", progress: 0.9 });
  });

  it("have nothing to say when the job was stopped before their turn", async () => {
    await follow(job({ status: "pending" }));
    await follow(job({ status: "cancelled" }));
    expect(fileJobOf("video", 1, "/m/a.avi")).toBeUndefined();
    expect(busyFileIds("video").size).toBe(0);
  });

  it("say why one failed", async () => {
    await follow(job());
    server.files = [file({ state: "failed", error: "encoder failed" }), second];
    await follow(job({ status: "failed" }));
    expect(fileJobOf("video", 1, "/m/a.avi")).toMatchObject({
      phase: "failed",
      error: "encoder failed",
      undoable: false,
    });
    expect(jobHasFileErrors(1)).toBe(true);
  });

  it.each([
    ["the originals were not kept", '{"keep_original": false}'],
    ["the result is a copy beside the original", '{"keep_original": true, "replace": false}'],
  ])("offer no undo when %s", async (_, settings) => {
    await follow(job({ settings }));
    server.files = [file({ state: "done", result_path: "/m/a.avi", result_size: 40 })];
    await follow(job({ status: "completed", settings }));
    expect(fileJobOf("video", 1, "/m/a.avi")?.undoable).toBe(false);
  });

  it("follow the newest job, and forget what was undone", async () => {
    server.files = [file({ state: "done", result_path: "/m/a.avi", result_size: 40 })];
    await follow(job());
    await follow(job({ status: "completed" }));
    server.files = [file()];
    await follow(job({ status: "completed" }), job({ id: 2, status: "pending" }));
    expect(fileJobOf("video", 1, "/m/a.avi")).toMatchObject({ jobId: 2, phase: "queued" });
    await follow(job({ status: "completed" }), job({ id: 2, status: "cancelled" }));
    const done = fileJobOf("video", 1, "/m/a.avi")!;
    expect(done).toMatchObject({ jobId: 1, phase: "done" });
    forgetFileJob(done);
    expect(fileJobOf("video", 1, "/m/a.avi")).toBeUndefined();
  });

  it("leave out a job that ended before the visit", async () => {
    await follow(job({ status: "completed" }));
    expect(read).not.toHaveBeenCalled();
    expect(endedJobIds()).toEqual([]);
  });

  it("start afresh when a job's id comes back after the history was cleared", async () => {
    await follow(job());
    server.files = [file({ state: "done", result_path: "/m/a.avi", result_size: 40 })];
    await follow(job({ status: "completed" }));
    server = { kind: null, files: [] };
    await follow(job({ type: "scan", settings: null }));
    expect(fileJobOf("video", 1, "/m/a.avi")).toBeUndefined();
  });

  it("change only the entry of the file that moved, and only then the busy set", async () => {
    await follow(job({ file_progress: { "1": 0.1 } }));
    const still = fileJobOf("video", 2, "/m/b.mp4");
    const busy = busyFileIds("video");
    await follow(job({ file_progress: { "1": 0.2 } }));
    expect(fileJobOf("video", 2, "/m/b.mp4")).toBe(still);
    expect(busyFileIds("video")).toBe(busy);
    expect(read).toHaveBeenCalledTimes(1);

    const heard = vi.fn();
    const stop = subscribeJobFiles(heard);
    await follow(job({ file_progress: { "1": 0.2 } }));
    expect(heard).not.toHaveBeenCalled();
    stop();
  });

  it("read a long list less often than a fast job moves through it", async () => {
    server.files = Array.from({ length: 1000 }, (_, i) => file({ id: i, path: `/m/${i}` }));
    await follow(job());
    read.mockClear();
    for (let n = 1; n <= 8; n++) {
      followJobs([job({ processed_files: n })], read, onEnd);
      await vi.advanceTimersByTimeAsync(500);
    }
    expect(read.mock.calls.length).toBeLessThanOrEqual(3);
  });
});
