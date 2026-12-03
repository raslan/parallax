// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { ObservatoryMark } from "./ObservatoryMark";
import { ParallaxMark } from "./ParallaxMark";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stubReducedMotion(reduce: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reduce && query.includes("prefers-reduced-motion"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));
}

describe.each([
  ["ObservatoryMark", ObservatoryMark, "O"],
  ["ParallaxMark", ParallaxMark, "P"],
])("%s", (_name, Mark, letter) => {
  it("renders its letter and is hidden from assistive tech", () => {
    stubReducedMotion(false);
    const { container } = render(<Mark size={24} />);
    expect(container.querySelector("text")?.textContent).toBe(letter);
    expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("does not orbit unless asked to", () => {
    stubReducedMotion(false);
    const { container } = render(<Mark size={24} />);
    expect(container.querySelector("animateMotion")).toBeNull();
  });

  it("orbits when animate is set and motion is allowed", () => {
    stubReducedMotion(false);
    const { container } = render(<Mark size={24} animate />);
    expect(container.querySelector("animateMotion")).not.toBeNull();
  });

  it("never orbits under prefers-reduced-motion", () => {
    stubReducedMotion(true);
    const { container } = render(<Mark size={24} animate />);
    expect(container.querySelector("animateMotion")).toBeNull();
  });
});

describe("ObservatoryMark sizes", () => {
  it("uses a thicker ring and bigger dot below 28px", () => {
    stubReducedMotion(false);
    const small = render(<ObservatoryMark size={20} />).container;
    const large = render(<ObservatoryMark size={40} />).container;
    const ring = (c: HTMLElement) =>
      Number(c.querySelector("ellipse")?.getAttribute("stroke-width"));
    const dot = (c: HTMLElement) => Number(c.querySelector("circle")?.getAttribute("r"));
    expect(ring(small)).toBeGreaterThan(ring(large));
    expect(dot(small)).toBeGreaterThan(dot(large));
  });
});
