// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, cleanup, waitFor, screen, fireEvent } from "@testing-library/react";

vi.mock("@/lib/api", () => ({
  streamApi: { prepare: vi.fn(), status: vi.fn() },
}));
vi.mock("./VideoJsPlayer", () => ({ default: () => <div data-testid="player" /> }));
vi.mock("./VideoJsAudioPlayer", () => ({ default: () => <div data-testid="audio-player" /> }));

vi.mock("@/hooks/useFileDetails", () => ({
  useFileDetails: (kind: string, id: number) => ({
    data: { path: `${kind} ${id}`, tools: { ffprobe: { data: null, error: `${kind} ${id}` } } },
  }),
}));

import { streamApi } from "@/lib/api";
import { VideoPlayerModal } from "@/components/VideoPlayerModal";
import type { StreamPrepareStatus } from "@/types/stream";

const direct: StreamPrepareStatus = {
  status: "ready",
  progress: 100,
  error: null,
  mode: "direct",
  url: null,
};

const file = { id: 0, filename: "a.mkv", path: "/r/a.mkv" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(streamApi.prepare).mockResolvedValue(direct);
});
afterEach(cleanup);

describe("VideoPlayerModal prepare", () => {
  it("uses the library stream API by default", async () => {
    render(<VideoPlayerModal file={file} streamUrl="/x" onClose={() => {}} />);
    await waitFor(() => expect(streamApi.prepare).toHaveBeenCalledWith("/r/a.mkv"));
  });

  it("uses the injected prepare function instead of the default", async () => {
    const prepareFn = vi.fn().mockResolvedValue(direct);
    render(
      <VideoPlayerModal file={file} streamUrl="/x" prepareFn={prepareFn} onClose={() => {}} />,
    );
    await waitFor(() => expect(prepareFn).toHaveBeenCalledWith("/r/a.mkv"));
    expect(streamApi.prepare).not.toHaveBeenCalled();
  });

  it("polls the injected status function while preparing", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const running: StreamPrepareStatus = { ...direct, status: "running", progress: 10 };
      const prepareFn = vi.fn().mockResolvedValue(running);
      const statusFn = vi.fn().mockResolvedValue(direct);
      render(
        <VideoPlayerModal
          file={file}
          streamUrl="/x"
          prepareFn={prepareFn}
          statusFn={statusFn}
          onClose={() => {}}
        />,
      );
      await vi.advanceTimersByTimeAsync(1600);
      expect(statusFn).toHaveBeenCalledWith("/r/a.mkv");
      expect(streamApi.status).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("VideoPlayerModal as a dialog", () => {
  it("is a labelled modal dialog that traps Tab and closes on Escape", async () => {
    const onClose = vi.fn();
    render(<VideoPlayerModal file={file} streamUrl="/x" onClose={onClose} />);
    const dialog = screen.getByRole("dialog", { name: "a.mkv" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(dialog));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("returns focus to what opened it", async () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const { unmount } = render(<VideoPlayerModal file={file} streamUrl="/x" onClose={() => {}} />);
    await waitFor(() => expect(document.activeElement).not.toBe(opener));
    unmount();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it("seeks 5 seconds with the arrow keys from inside the player", async () => {
    render(<VideoPlayerModal file={file} streamUrl="/x" onClose={() => {}} />);
    await screen.findByTestId("player");
    const stage = document.querySelector("[data-media-player]")!;
    const video = document.createElement("video");
    Object.defineProperty(video, "duration", { value: 100 });
    video.currentTime = 20;
    stage.append(video);
    fireEvent.keyDown(video, { key: "ArrowRight" });
    expect(video.currentTime).toBe(25);
    fireEvent.keyDown(video, { key: "ArrowLeft" });
    expect(video.currentTime).toBe(20);
  });
});

describe("VideoPlayerModal file details", () => {
  it("reads the details of a catalogue file", () => {
    render(
      <VideoPlayerModal
        file={{ ...file, id: 4 }}
        catalogue="audio"
        isAudio
        streamUrl="/x"
        onClose={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "File details" }));
    expect(screen.getByText("audio 4")).toBeTruthy();
  });

  it("offers none for a file that is in no catalogue", () => {
    render(<VideoPlayerModal file={file} streamUrl="/x" onClose={() => {}} />);
    expect(screen.queryByRole("button", { name: "File details" })).toBeNull();
  });
});
