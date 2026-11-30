import { describe, expect, it, vi } from "vitest";
import { audioBoundary } from "./boundary";

const view = (playing: boolean) => ({
  playing,
  onToggle: vi.fn(),
  onPrev: vi.fn(),
  onNext: vi.fn(),
  onSeekFraction: vi.fn(),
});

describe("audioBoundary", () => {
  it("not yet at the edge while playing: goes to the edge and pauses", () => {
    const v = view(true);
    audioBoundary(v, "next", false);
    expect(v.onSeekFraction).toHaveBeenCalledWith(1);
    expect(v.onToggle).toHaveBeenCalledTimes(1);
    expect(v.onNext).not.toHaveBeenCalled();
  });

  it("not yet at the edge while paused: goes to the edge and stays", () => {
    const v = view(false);
    audioBoundary(v, "prev", false);
    expect(v.onSeekFraction).toHaveBeenCalledWith(0);
    expect(v.onToggle).not.toHaveBeenCalled();
    expect(v.onPrev).not.toHaveBeenCalled();
  });

  it("parked at the edge and paused: moves in that direction", () => {
    const v = view(false);
    audioBoundary(v, "next", true);
    expect(v.onNext).toHaveBeenCalledTimes(1);
    expect(v.onSeekFraction).not.toHaveBeenCalled();
    expect(v.onToggle).not.toHaveBeenCalled();
  });

  it("parked at the edge and playing: pauses instead", () => {
    const v = view(true);
    audioBoundary(v, "prev", true);
    expect(v.onToggle).toHaveBeenCalledTimes(1);
    expect(v.onPrev).not.toHaveBeenCalled();
    expect(v.onSeekFraction).not.toHaveBeenCalled();
  });
});
