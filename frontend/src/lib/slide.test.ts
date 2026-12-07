// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { slideIn, SLIDE_MS } from "./slide";

function reduceMotion(on: boolean) {
  window.matchMedia = ((q: string) => ({
    matches: on && q.includes("prefers-reduced-motion"),
  })) as typeof window.matchMedia;
}

function el(animate?: unknown) {
  const node = document.createElement("div");
  (node as unknown as { animate: unknown }).animate = animate;
  return node;
}

afterEach(() => reduceMotion(false));

describe("slideIn", () => {
  it("next enters from below and settles in place", () => {
    reduceMotion(false);
    const animate = vi.fn(() => ({}) as Animation);
    slideIn(el(animate), 1);
    const [frames, options] = animate.mock.calls[0] as unknown as [
      Keyframe[],
      KeyframeAnimationOptions,
    ];
    expect(frames[0]?.transform).toBe("translateY(100%)");
    expect(frames[frames.length - 1]?.transform ?? "none").toBe("none");
    expect(options.duration).toBe(SLIDE_MS);
  });

  it("previous enters from above", () => {
    reduceMotion(false);
    const animate = vi.fn(() => ({}) as Animation);
    slideIn(el(animate), -1);
    const [frames] = animate.mock.calls[0] as unknown as [Keyframe[]];
    expect(frames[0]?.transform).toBe("translateY(-100%)");
  });

  it("fades instead of sliding under reduced motion", () => {
    reduceMotion(true);
    const animate = vi.fn(() => ({}) as Animation);
    slideIn(el(animate), 1);
    const [frames] = animate.mock.calls[0] as unknown as [Keyframe[]];
    expect(frames.every((f) => f.transform === undefined)).toBe(true);
    expect(frames[0]?.opacity).toBe(0);
  });

  it("does nothing where the browser has no Web Animations", () => {
    expect(slideIn(el(undefined), 1)).toBeNull();
  });
});
