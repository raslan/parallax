// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BulkJobProgress } from "./BulkJobProgress";

const idle = {
  jobId: null,
  job: null,
  status: null,
  progress: 0,
  currentFile: null,
  error: null,
  start: vi.fn(),
  stop: vi.fn(),
  resume: vi.fn(),
  launch: vi.fn(),
  cancel: vi.fn(),
  starting: false,
  startError: null,
  isRunning: false,
  isDone: false,
};

afterEach(cleanup);

describe("BulkJobProgress", () => {
  it("shows nothing before there is a job", () => {
    const { container } = render(<BulkJobProgress job={idle} />);
    expect(container.firstChild).toBeNull();
  });

  it("shows a failed start when no earlier job is on screen", () => {
    render(<BulkJobProgress job={{ ...idle, startError: "No space left" }} />);
    expect(screen.getByText("No space left")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Compression failed");
  });

  it("does not report an earlier success over a failed start", () => {
    const done = { ...idle, jobId: 3, status: "completed", isDone: true };
    render(<BulkJobProgress job={done} startError="No space left" />);
    expect(screen.getByRole("status").textContent).toBe("Compression failed");
  });
});
