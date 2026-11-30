// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import type { AudioPlayer } from "./useAudioPlayer";
import type { AudioProgress } from "./useAudioPlayer";
import { useAudioKeys } from "./useAudioKeys";

const entry = { relPath: "a/b.flac", name: "b.flac", kind: "audio" } as never;

function setup(playing: boolean, position: number, duration = 100) {
  const player = {
    current: entry,
    playing,
    skip: vi.fn(),
    next: vi.fn(),
    prev: vi.fn(),
    toggle: vi.fn(),
    seek: vi.fn(),
    onSeekFraction: vi.fn(),
  } as unknown as AudioPlayer;
  const progress: AudioProgress = { position, duration };
  renderHook(() => useAudioKeys(player, progress));
  return player;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("useAudioKeys", () => {
  it("an arrow seeks five seconds while a recording is loaded", () => {
    const player = setup(false, 50);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(player.skip).toHaveBeenCalledWith(5);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(player.skip).toHaveBeenCalledWith(-5);
  });

  it("does nothing without a loaded recording", () => {
    const skip = vi.fn();
    const player = { current: null, skip } as unknown as AudioPlayer;
    renderHook(() => useAudioKeys(player, { position: 0, duration: 100 }));
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(skip).not.toHaveBeenCalled();
  });

  it("at the end, pauses or goes to the next recording", () => {
    const playing = setup(true, 99);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(playing.toggle).toHaveBeenCalledTimes(1);
    expect(playing.next).not.toHaveBeenCalled();

    const parked = setup(false, 99);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(parked.next).toHaveBeenCalledTimes(1);
    expect(parked.skip).not.toHaveBeenCalled();
  });

  it("at the start, goes to the previous recording only when parked and paused", () => {
    const player = setup(false, 0.2);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(player.prev).toHaveBeenCalledTimes(1);
  });

  it("ignores keys aimed at a control or a slider", () => {
    const player = setup(false, 50);
    const button = document.createElement("button");
    document.body.appendChild(button);
    button.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    const slider = document.createElement("div");
    slider.setAttribute("role", "slider");
    document.body.appendChild(slider);
    slider.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(player.skip).not.toHaveBeenCalled();
  });

  it("ignores a held key that has already reached the edge", () => {
    const player = setup(false, 100);
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, repeat: true }),
    );
    expect(player.next).not.toHaveBeenCalled();
  });
});
