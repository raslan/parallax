// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { StatsPoint } from "@/types/stats";
import { SavingsChart } from "./SavingsChart";

const point = (t: string): StatsPoint => ({ t, jobs: 1, files: 1, bytes_saved: 1024 });
const POINTS = [point("2026-01-01"), point("2026-01-02"), point("2026-01-03")];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** The chart's scrub area, 300px wide: x=300 is the last bucket. */
function scrubArea() {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    left: 0,
    width: 300,
  } as DOMRect);
  render(<SavingsChart points={POINTS} />);
  return screen.getByRole("img").parentElement!;
}

// The total only appears in the read-out; the axis shows the two end dates.
const readOut = () => screen.queryByText("3.0 KB");

describe("SavingsChart read-out", () => {
  it("opens on a tap and stays after the finger lifts", () => {
    const area = scrubArea();
    fireEvent.pointerDown(area, { clientX: 300, pointerType: "touch" });
    fireEvent.pointerUp(area, { pointerType: "touch" });
    fireEvent.pointerOut(area, { pointerType: "touch" });
    expect(readOut()).toBeTruthy();
  });

  it("closes when the touch turns into a page scroll", () => {
    const area = scrubArea();
    fireEvent.pointerDown(area, { clientX: 300, pointerType: "touch" });
    fireEvent.pointerCancel(area, { pointerType: "touch" });
    expect(readOut()).toBeNull();
  });

  it("closes when the mouse leaves", () => {
    const area = scrubArea();
    fireEvent.pointerMove(area, { clientX: 300, pointerType: "mouse" });
    expect(readOut()).toBeTruthy();
    fireEvent.pointerOut(area, { pointerType: "mouse" });
    expect(readOut()).toBeNull();
  });
});
