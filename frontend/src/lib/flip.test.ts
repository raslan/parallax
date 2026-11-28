// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { flipFrom } from "./flip";

const rect = { left: 10, top: 20, width: 100, height: 50 } as DOMRect;

function stubReduced(reduced: boolean) {
  vi.stubGlobal("matchMedia", (q: string) => ({
    matches: reduced && q.includes("reduce"),
    addEventListener() {},
    removeEventListener() {},
  }));
}

function target() {
  const el = document.createElement("div");
  el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 200 }) as DOMRect;
  const animate = vi.fn(() => ({ finished: Promise.resolve() }) as unknown as Animation);
  el.animate = animate as unknown as typeof el.animate;
  return { el, animate };
}

afterEach(() => vi.unstubAllGlobals());

describe("flipFrom", () => {
  it("grows from the rect with transform and opacity only", () => {
    stubReduced(false);
    const { el, animate } = target();
    flipFrom(rect, el, { duration: 200 });
    const [frames, opts] = animate.mock.calls[0] as unknown as [
      Keyframe[],
      KeyframeAnimationOptions,
    ];
    expect(frames[0]?.transform).toContain("scale(0.25, 0.25)");
    expect(frames[1]?.transform).toBe("none");
    expect(opts.duration).toBe(200);
    for (const f of frames) {
      expect(
        Object.keys(f).every((k) =>
          ["transform", "transformOrigin", "opacity", "offset"].includes(k),
        ),
      ).toBe(true);
    }
  });

  it("returns to the rect when reversed", () => {
    stubReduced(false);
    const { el, animate } = target();
    flipFrom(rect, el, { duration: 200, reverse: true });
    const [frames] = animate.mock.calls[0] as unknown as [Keyframe[]];
    expect(frames[0]?.transform).toBe("none");
    expect(frames[1]?.transform).toContain("scale(0.25, 0.25)");
  });

  it("is a plain fade under reduced motion: no transform at all", () => {
    stubReduced(true);
    const { el, animate } = target();
    flipFrom(rect, el, { duration: 200 });
    const [frames] = animate.mock.calls[0] as unknown as [Keyframe[]];
    expect(frames.some((f) => "transform" in f)).toBe(false);
    expect(el.style.transform).toBe("");
  });

  it("returns null when there is no Web Animations support", () => {
    stubReduced(false);
    const el = document.createElement("div");
    expect(flipFrom(rect, el, { duration: 200 })).toBeNull();
  });
});
