import { describe, expect, it } from "vitest";
import { MAX_ZOOM, wheelZoom } from "./wheelZoom";

const wheel = (deltaY: number, over: Partial<WheelEvent> = {}) => ({
  deltaY,
  deltaMode: 0,
  ctrlKey: false,
  ...over,
});

describe("wheelZoom", () => {
  it("moves about a tenth for one mouse notch", () => {
    expect(wheelZoom(1, wheel(-100))).toBeCloseTo(1.105, 3);
    expect(wheelZoom(3, wheel(-100))).toBeCloseTo(3.316, 3);
  });

  it("counts a notch reported in lines the same way", () => {
    expect(wheelZoom(1, wheel(-3, { deltaMode: 1 }))).toBeCloseTo(1.105, 3);
  });

  it("follows the fingers on a trackpad pinch, but not a Ctrl+wheel notch", () => {
    expect(wheelZoom(1, wheel(-10, { ctrlKey: true }))).toBeCloseTo(1.105, 3);
    expect(wheelZoom(1, wheel(-100, { ctrlKey: true }))).toBeCloseTo(1.105, 3);
  });

  it("stays between fitted and the maximum, landing exactly on fitted", () => {
    expect(wheelZoom(wheelZoom(1, wheel(-100)), wheel(100))).toBe(1);
    expect(wheelZoom(1, wheel(500))).toBe(1);
    expect(wheelZoom(MAX_ZOOM, wheel(-500))).toBe(MAX_ZOOM);
  });
});
