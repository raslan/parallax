// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { SyncProgress } from "./SyncProgress";
import type { SyncSnapshot, SyncSummary, SyncVideo, SyncVideoState } from "@/types/shows";

afterEach(cleanup);

const video = (id: number, state: SyncVideoState, reason: string | null = null): SyncVideo => ({
  id,
  title: `Clip ${id}`,
  state,
  reason,
});

const base: SyncSnapshot = {
  move: null,
  active: true,
  phase: "downloading",
  error: null,
  errors: [],
  total: 7,
  done: 2,
  waiting: 0,
  limited_by: null,
  queued: 3,
  videos: [
    { id: 1, title: "First clip", progress: 30, speed: "1 MiB/s", eta: null },
    { id: 2, title: "Second clip", progress: 80, speed: null, eta: null },
  ],
  queue: [
    video(1, "downloading"),
    video(2, "downloading"),
    video(3, "downloaded"),
    video(4, "failed", "HTTP Error 503"),
    video(5, "waiting"),
    video(6, "waiting"),
    video(7, "waiting"),
  ],
  summary: null,
};

const summary: SyncSummary = {
  finished_at: "2026-01-01T00:00:00",
  added: 4,
  held: 1,
  failed: [{ id: 4, title: "Clip 4", reason: "HTTP Error 503" }],
  unavailable: [{ id: 9, title: "Clip 9", reason: "The video is private." }],
  errors: [],
  stopped: false,
  waiting: 0,
  limited_by: null,
};

function show(snapshot: SyncSnapshot, retryDisabled = false) {
  const onCancel = vi.fn();
  const onRetry = vi.fn();
  const view = render(
    <SyncProgress
      snapshot={snapshot}
      retryDisabled={retryDisabled}
      onCancel={onCancel}
      onRetry={onRetry}
    />,
  );
  return { ...view, onCancel, onRetry };
}

describe("SyncProgress", () => {
  it("shows the count and each video's progress, and cancels", () => {
    const { onCancel } = show(base);
    expect(screen.getByText("Downloading 4 of 7")).toBeTruthy();
    expect(screen.getByText("30%")).toBeTruthy();
    expect(screen.getByText("80%")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalled();
  });

  it("groups the queue, with failures and their reasons open from the start", () => {
    show(base);
    const failed = screen.getByRole("list", { name: "Failed" });
    expect(within(failed).getByText("HTTP Error 503")).toBeTruthy();
    expect(screen.queryByText("Clip 5")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Waiting (3)" }));
    expect(screen.getByText("Clip 5")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Downloaded (1)" }));
    expect(screen.getByText("Clip 3")).toBeTruthy();
  });

  it("shows every source that could not be listed while the rest go on", () => {
    show({ ...base, errors: ["One: No answer.", "Two: Gone."] });
    expect(screen.getByRole("alert").textContent).toBe("One: No answer.Two: Gone.");
  });

  it("fills the bar from finished and running progress", () => {
    show(base);
    // (2 + 0.3 + 0.8) / 7 = 44.28%
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("44");
  });

  it("says when it is waiting between videos", () => {
    show({ ...base, waiting: 1 });
    expect(screen.getByText("Waiting before the next video")).toBeTruthy();
  });

  it("never counts past the total", () => {
    show({ ...base, total: 3 });
    expect(screen.getByText("Downloading 3 of 3")).toBeTruthy();
  });

  it("keeps a summary of the last sync, with a retry for what failed", () => {
    const { onRetry } = show({ ...base, active: false, summary });
    expect(
      screen.getByText("Last sync: 4 added · 1 held for review · 1 failed · 1 unavailable"),
    ).toBeTruthy();
    expect(screen.getByText("HTTP Error 503")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry failed videos" }));
    expect(onRetry).toHaveBeenCalled();
  });

  it("offers no retry when nothing failed, and shows why a sync stopped", () => {
    show({
      ...base,
      active: false,
      summary: { ...summary, added: 0, held: 0, failed: [], unavailable: [], errors: ["Gone"] },
    });
    expect(screen.getByText("Last sync: Nothing new")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe("Gone");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("explains a rate limit and offers to resume, with nothing failed", () => {
    const limited = { ...summary, failed: [], waiting: 97, limited_by: "YouTube" };
    const { onRetry } = show({ ...base, active: false, summary: limited });
    expect(screen.getByText(/^Last sync, stopped early: 4 added .* 97 waiting$/)).toBeTruthy();
    expect(screen.getByText("YouTube is limiting this connection")).toBeTruthy();
    expect(screen.getByText(/roughly 300 videos an hour/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Retry failed videos" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    expect(onRetry).toHaveBeenCalled();
  });

  it("gives YouTube's figure only for YouTube", () => {
    const limited = { ...summary, waiting: 1, limited_by: "x.example" };
    show({ ...base, active: false, summary: limited });
    expect(screen.getByText("x.example is limiting this connection")).toBeTruthy();
    expect(screen.queryByText(/300 videos/)).toBeNull();
  });

  it("says so while the running videos finish", () => {
    show({ ...base, limited_by: "YouTube" });
    expect(screen.getByRole("status").textContent).toContain("no more videos are started");
  });

  it("shows nothing when the show was never synced", () => {
    const { container } = show({ ...base, active: false });
    expect(container.textContent).toBe("");
  });
});
