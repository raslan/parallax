// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { renderHook, act, cleanup, waitFor } from "@testing-library/react";
import type { RefObject } from "react";
import { usePausedVideo } from "./usePausedVideo";

let root: HTMLDivElement;

beforeEach(() => {
  root = document.createElement("div");
  document.body.appendChild(root);
});
afterEach(() => {
  cleanup();
  root.remove();
});

/** A <video> whose `paused` the test controls (jsdom has no playback). */
function addVideo(paused: boolean) {
  const v = document.createElement("video");
  let isPaused = paused;
  Object.defineProperty(v, "paused", { get: () => isPaused });
  v.play = vi.fn(() => Promise.resolve());
  root.appendChild(v);
  return {
    v,
    set(next: boolean) {
      isPaused = next;
      v.dispatchEvent(new Event(next ? "pause" : "play"));
    },
  };
}

const hook = () =>
  renderHook(() => usePausedVideo({ current: root } as RefObject<HTMLElement | null>));

describe("usePausedVideo", () => {
  it("is not paused when there is no video", () => {
    expect(hook().result.current.paused).toBe(false);
  });

  it("follows the video's play and pause", () => {
    const video = addVideo(true);
    const { result } = hook();
    expect(result.current.paused).toBe(true);
    act(() => video.set(false));
    expect(result.current.paused).toBe(false);
    act(() => video.set(true));
    expect(result.current.paused).toBe(true);
  });

  it("picks up a video that arrives after the first render", async () => {
    const { result } = hook();
    expect(result.current.paused).toBe(false);
    act(() => {
      addVideo(true);
    });
    await waitFor(() => expect(result.current.paused).toBe(true));
  });

  it("follows the new video when the old one is replaced", async () => {
    const first = addVideo(false);
    const { result } = hook();
    expect(result.current.paused).toBe(false);
    act(() => {
      first.v.remove();
      addVideo(true);
    });
    await waitFor(() => expect(result.current.paused).toBe(true));
  });

  it("is not paused once the video is removed", async () => {
    const video = addVideo(true);
    const { result } = hook();
    expect(result.current.paused).toBe(true);
    act(() => video.v.remove());
    await waitFor(() => expect(result.current.paused).toBe(false));
  });

  it("play() starts the video", () => {
    const video = addVideo(true);
    const { result } = hook();
    act(() => result.current.play());
    expect(video.v.play).toHaveBeenCalledTimes(1);
  });
});
