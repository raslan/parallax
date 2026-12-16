// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";

const getJobs = vi.fn();
const getJobLogs = vi.fn();
const clearJobHistory = vi.fn();
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      getJobs: () => getJobs(),
      getJobLogs: () => getJobLogs(),
      clearJobHistory: () => clearJobHistory(),
    },
  };
});

beforeEach(() => {
  getJobs.mockReset();
  getJobLogs.mockReset().mockResolvedValue([]);
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(cleanup);

import { Jobs } from "./Jobs";

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Jobs />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const failedJob = {
  id: 7,
  type: "subtitle_sync",
  status: "failed",
  progress: 0,
  total_files: 1,
  processed_files: 0,
  library_id: null,
  current_file: null,
  error: "bad audio",
  settings: null,
  created_at: "2026-09-04T09:00:00Z",
  started_at: null,
  finished_at: null,
};

const runningJob = {
  id: 12,
  type: "compress",
  status: "running",
  progress: 40,
  total_files: 5,
  processed_files: 2,
  library_id: null,
  current_file: null,
  error: null,
  settings: null,
  created_at: "2026-09-04T09:00:00Z",
  started_at: null,
  finished_at: null,
};

describe("Jobs page duration", () => {
  it("says how long a finished job ran, from its start to its end", async () => {
    getJobs.mockResolvedValue([
      {
        ...failedJob,
        status: "completed",
        error: null,
        started_at: "2026-09-04T09:10:00",
        finished_at: "2026-09-04T10:14:12",
      },
    ]);
    renderAt("/jobs");
    expect(await screen.findByText(/took 1h 4m 12s/)).toBeTruthy();
  });

  it("says nothing for a job that never started", async () => {
    getJobs.mockResolvedValue([failedJob]);
    renderAt("/jobs");
    await screen.findByText(/Subtitle sync/);
    expect(screen.queryByText(/took/)).toBeNull();
  });
});

describe("Jobs page focus param", () => {
  it("opens the focused job's log automatically", async () => {
    getJobs.mockResolvedValue([failedJob]);
    const { container } = renderAt("/jobs?focus=7");
    await screen.findByText(/Subtitle sync/);
    expect(getJobLogs).toHaveBeenCalled();
    expect(container.querySelector(".animate-pulse-ring")).toBeTruthy();
  });

  it("opens the log for a focused non-failed job", async () => {
    getJobs.mockResolvedValue([runningJob]);
    renderAt("/jobs?focus=12");
    await screen.findByText(/Compress/);
    expect(getJobLogs).toHaveBeenCalled();
  });

  it("does not throw when focus id matches no job", async () => {
    getJobs.mockResolvedValue([failedJob]);
    const { container } = renderAt("/jobs?focus=999");
    expect(await screen.findByText(/Subtitle sync/)).toBeDefined();
    expect(container.querySelector(".animate-pulse-ring")).toBeNull();
  });
});

describe("Jobs page clear history", () => {
  it("shows why clearing the history failed", async () => {
    getJobs.mockResolvedValue([failedJob]);
    clearJobHistory.mockRejectedValue(new Error("database is locked"));
    const error = vi.spyOn(toast, "error").mockImplementation(() => "");
    renderAt("/jobs");
    fireEvent.click(await screen.findByRole("button", { name: "Clear history" }));
    await waitFor(() => expect(error).toHaveBeenCalled());
    expect(String(error.mock.calls[0]?.[0])).toContain("database is locked");
    error.mockRestore();
  });
});
