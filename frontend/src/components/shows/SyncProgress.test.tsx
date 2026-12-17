// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SyncProgress } from "./SyncProgress";
import type { SyncSnapshot } from "@/types/shows";

afterEach(cleanup);

const base: SyncSnapshot = {
  active: true,
  phase: "downloading",
  error: null,
  total: 7,
  done: 2,
  waiting: 0,
  queued: 3,
  videos: [
    { id: 1, title: "First clip", progress: 30, speed: "1 MiB/s", eta: null },
    { id: 2, title: "Second clip", progress: 80, speed: null, eta: null },
  ],
};

describe("SyncProgress", () => {
  it("shows the count and each video's progress, and cancels", () => {
    const onCancel = vi.fn();
    render(<SyncProgress snapshot={base} onCancel={onCancel} />);
    expect(screen.getByText("Downloading 4 of 7")).toBeTruthy();
    expect(screen.getByText("30%")).toBeTruthy();
    expect(screen.getByText("80%")).toBeTruthy();
    expect(screen.getByText("3 queued")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalled();
  });

  it("fills the bar from finished and running progress, and hides an empty queue", () => {
    render(<SyncProgress snapshot={{ ...base, queued: 0 }} onCancel={vi.fn()} />);
    // (2 + 0.3 + 0.8) / 7 = 44.28%
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("44");
    expect(screen.queryByText(/queued/)).toBeNull();
  });

  it("says when it is waiting between videos", () => {
    render(<SyncProgress snapshot={{ ...base, waiting: 1 }} onCancel={vi.fn()} />);
    expect(screen.getByText("Waiting before the next video")).toBeTruthy();
  });

  it("never counts past the total", () => {
    render(<SyncProgress snapshot={{ ...base, total: 3, queued: 0 }} onCancel={vi.fn()} />);
    expect(screen.getByText("Downloading 3 of 3")).toBeTruthy();
  });

  it("says why a stopped sync stopped and shows nothing when idle", () => {
    const { rerender, container } = render(
      <SyncProgress
        snapshot={{ ...base, active: false, error: "Folder missing" }}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByRole("alert").textContent).toBe("Folder missing");
    rerender(<SyncProgress snapshot={{ ...base, active: false }} onCancel={vi.fn()} />);
    expect(container.textContent).toBe("");
  });
});
