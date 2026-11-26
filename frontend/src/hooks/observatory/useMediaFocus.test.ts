// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { useMediaFocus } from "./useMediaFocus";

describe("useMediaFocus", () => {
  it("claiming video pauses the registered audio, not the video", () => {
    const { result } = renderHook(() => useMediaFocus());
    const pauseAudio = vi.fn();
    const pauseVideo = vi.fn();
    const offA = result.current.registerPause("audio", pauseAudio);
    const offV = result.current.registerPause("video", pauseVideo);
    result.current.claim("video");
    expect(pauseAudio).toHaveBeenCalledTimes(1);
    expect(pauseVideo).not.toHaveBeenCalled();
    result.current.claim("audio");
    expect(pauseVideo).toHaveBeenCalledTimes(1);
    offA();
    offV();
  });

  it("an unregistered pause is no longer called", () => {
    const { result } = renderHook(() => useMediaFocus());
    const pauseAudio = vi.fn();
    result.current.registerPause("audio", pauseAudio)();
    result.current.claim("video");
    expect(pauseAudio).not.toHaveBeenCalled();
  });
});
