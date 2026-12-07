import { describe, it, expect } from "vitest";
import { swipeStep } from "./observatorySwipe";

const from = { x: 200, y: 400 };
const to = (dx: number, dy: number) => ({ clientX: from.x + dx, clientY: from.y + dy });

describe("swipeStep", () => {
  it("a left swipe on the x axis is next, a right swipe is previous", () => {
    expect(swipeStep(from, to(-60, 5), "x")).toBe(1);
    expect(swipeStep(from, to(60, -5), "x")).toBe(-1);
  });

  it("an upward swipe on the y axis is next, a downward swipe is previous", () => {
    expect(swipeStep(from, to(5, -60), "y")).toBe(1);
    expect(swipeStep(from, to(-5, 60), "y")).toBe(-1);
  });

  it("a short movement is not a swipe", () => {
    expect(swipeStep(from, to(-49, 0), "x")).toBe(0);
    expect(swipeStep(from, to(0, -49), "y")).toBe(0);
    expect(swipeStep(from, to(-50, 0), "x")).toBe(1);
  });

  it("a movement that is not clearly along the axis is not a swipe", () => {
    expect(swipeStep(from, to(-60, 50), "x")).toBe(0);
    expect(swipeStep(from, to(50, -60), "y")).toBe(0);
  });

  it("a swipe along one axis is nothing on the other", () => {
    expect(swipeStep(from, to(-80, 0), "y")).toBe(0);
    expect(swipeStep(from, to(0, -80), "x")).toBe(0);
  });
});
