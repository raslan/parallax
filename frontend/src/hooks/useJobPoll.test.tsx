// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useJobPoll } from "./useJobPoll";
import type { Job } from "@/types/job";

const job = (id: number, status: Job["status"]): Job => ({
  id,
  type: "compress",
  status,
  library_id: 1,
  progress: status === "running" ? 40 : 100,
  total_files: 3,
  processed_files: status === "running" ? 1 : 3,
  current_file: null,
  error: status === "failed" ? "GPU encode failed: boom" : null,
  settings: null,
  created_at: "",
  started_at: null,
  finished_at: null,
});

const getJob = vi.fn();

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, getJob: (id: number) => getJob(id) } };
});

function wrap(qc: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
}

describe("useJobPoll", () => {
  beforeEach(() => {
    getJob.mockReset();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("follows a retry that starts from a job already cached as terminal", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    getJob.mockImplementation((id: number) =>
      Promise.resolve(id === 1 ? job(1, "failed") : job(id, "running")),
    );

    const { result } = renderHook(() => useJobPoll({ intervalMs: 20 }), {
      wrapper: wrap(qc),
    });

    result.current.start(1);
    await waitFor(() => expect(result.current.status).toBe("failed"));

    // The retry button hands back the new job's id.
    result.current.start(2);
    await waitFor(() => expect(result.current.jobId).toBe(2));
    expect(result.current.status).toBe("running");
    expect(result.current.job?.id).toBe(2);

    // The new job must actually be polled, not left on the stale terminal entry.
    await waitFor(() => expect(getJob).toHaveBeenCalledWith(2));
    const callsForTwo = getJob.mock.calls.filter(([id]) => id === 2).length;
    await waitFor(() =>
      expect(getJob.mock.calls.filter(([id]) => id === 2).length).toBeGreaterThan(callsForTwo),
    );
  });
});

describe("useJobPoll with a pre-cached entry", () => {
  beforeEach(() => getJob.mockReset());

  it("polls a retry whose id was already seen as terminal", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    // e.g. the Jobs page / a previous mount already read this job as finished
    qc.setQueryData(["job", 2], job(2, "completed"));
    getJob.mockImplementation((id: number) => Promise.resolve(job(id, "running")));

    const { result } = renderHook(() => useJobPoll({ intervalMs: 20 }), { wrapper: wrap(qc) });
    result.current.start(2);
    await waitFor(() => expect(result.current.jobId).toBe(2));
    const first = getJob.mock.calls.length;
    await waitFor(() => expect(getJob.mock.calls.length).toBeGreaterThan(first), {
      timeout: 1000,
    });
  });
});
