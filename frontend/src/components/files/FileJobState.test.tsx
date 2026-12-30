// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { followJobs } from "@/lib/jobFilesStore";
import type { Job } from "@/types/job";
import { WithFileJob } from "./FileJobState";

afterEach(cleanup);

it("a tick of one file's progress redraws one card out of two hundred", async () => {
  const files = Array.from({ length: 200 }, (_, id) => ({ id, path: `/m/${id}.mp4` }));
  const drawn = vi.fn();
  render(
    files.map((f) => (
      <WithFileJob key={f.id} kind="video" file={f}>
        {(job) => {
          drawn(f.id);
          return <p>{`${f.id}: ${job?.progress ?? job?.phase ?? "at rest"}`}</p>;
        }}
      </WithFileJob>
    )),
  );
  const job = (progress: number) =>
    ({
      id: 1,
      type: "compress",
      status: "running",
      file_progress: { "7": progress },
    }) as unknown as Job;
  const read = () =>
    Promise.resolve({
      kind: "video" as const,
      files: files.map((f) => ({
        ...f,
        state: "queued" as const,
        size: 1,
        codec: null,
        result_path: null,
        result_size: null,
        error: null,
      })),
    });
  act(() => followJobs([job(0.1)], read, () => {}));
  expect(await screen.findByText("7: 0.1")).toBeTruthy();
  expect(screen.getByText("8: queued")).toBeTruthy();

  drawn.mockClear();
  act(() => followJobs([job(0.2)], read, () => {}));
  expect(screen.getByText("7: 0.2")).toBeTruthy();
  expect(drawn.mock.calls).toEqual([[7]]);
});
