// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useStackedList } from "./useStackedList";

function stubDesktop(matches: boolean) {
  vi.stubGlobal("matchMedia", () => ({
    matches,
    addEventListener() {},
    removeEventListener() {},
  }));
}

const box = (width: number) =>
  Object.defineProperty(document.createElement("div"), "clientWidth", { value: width });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useStackedList", () => {
  it("is stacked on a phone, however wide", () => {
    stubDesktop(false);
    const { result } = renderHook(() => useStackedList());
    act(() => result.current[1](box(900)));
    expect(result.current[0]).toBe(true);
  });

  // The rows sit 4px inside each side of the list's box, and stack under 40rem (index.css).
  it.each([
    [647, true],
    [648, false],
  ])("on desktop follows the rows' own width (%s px box)", (width, stacked) => {
    stubDesktop(true);
    const { result } = renderHook(() => useStackedList());
    act(() => result.current[1](box(width)));
    expect(result.current[0]).toBe(stacked);
  });

  it.each([
    [639, true],
    [640, false],
  ])("takes a box with no inset as the rows' width (%s px box)", (width, stacked) => {
    stubDesktop(true);
    const { result } = renderHook(() => useStackedList(0));
    act(() => result.current[1](box(width)));
    expect(result.current[0]).toBe(stacked);
  });

  it("is not stacked before there is a list to measure", () => {
    stubDesktop(true);
    const { result } = renderHook(() => useStackedList());
    expect(result.current[0]).toBe(false);
  });
});
