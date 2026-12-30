// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { useKeepScroll } from "./useKeepScroll";

/** An element that clamps its scroll the way a browser does. */
function scrollable(max: number) {
  const el = document.createElement("div");
  let top = 0;
  const box = { max };
  Object.defineProperty(el, "scrollTop", {
    get: () => top,
    set: (v: number) => (top = Math.max(0, Math.min(v, box.max))),
  });
  return { el, box };
}
/** Time enough for a place to settle, after which scrolling is the user's. */
const settle = () => vi.advanceTimersByTime(400);
const scrollTo = (el: HTMLElement, top: number) => {
  settle();
  el.scrollTop = top;
  el.dispatchEvent(new Event("scroll"));
};

beforeEach(() =>
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] }),
);
afterEach(() => vi.useRealTimers());

describe("useKeepScroll", () => {
  it("returns to the same position in the same folder, and to the top in another", () => {
    const { el } = scrollable(5000);
    const view = renderHook(({ key }) => useKeepScroll(el, key), {
      initialProps: { key: "/files|1|a" },
    });
    scrollTo(el, 900);
    view.rerender({ key: "/files|1|b" });
    expect(el.scrollTop).toBe(0);
    view.rerender({ key: "/files|1|a" });
    expect(el.scrollTop).toBe(900);
  });

  it("waits for the page to be tall enough again", () => {
    const { el, box } = scrollable(5000);
    const first = renderHook(() => useKeepScroll(el, "tall"));
    scrollTo(el, 900);
    first.unmount();

    box.max = 100;
    el.scrollTop = 0;
    renderHook(() => useKeepScroll(el, "tall"));
    expect(el.scrollTop).toBe(100);
    el.dispatchEvent(new Event("scroll")); // the clamp must not replace what was saved
    box.max = 5000;
    vi.advanceTimersToNextFrame();
    expect(el.scrollTop).toBe(900);
  });

  it("gives way as soon as the user scrolls", () => {
    const { el, box } = scrollable(5000);
    const first = renderHook(() => useKeepScroll(el, "gesture"));
    scrollTo(el, 900);
    first.unmount();

    box.max = 100;
    renderHook(() => useKeepScroll(el, "gesture"));
    el.dispatchEvent(new Event("wheel"));
    box.max = 5000;
    scrollTo(el, 40);
    vi.advanceTimersToNextFrame();
    expect(el.scrollTop).toBe(40);
  });

  it("holds against a list that scrolls the page as it mounts", () => {
    const { el } = scrollable(5000);
    const first = renderHook(() => useKeepScroll(el, "list"));
    scrollTo(el, 900);
    first.unmount();

    renderHook(() => useKeepScroll(el, "list"));
    vi.advanceTimersToNextFrame();
    el.scrollTop = 0;
    el.dispatchEvent(new Event("scroll"));
    vi.advanceTimersToNextFrame();
    expect(el.scrollTop).toBe(900);
    settle();
    scrollTo(el, 0);
    settle();
    expect(el.scrollTop).toBe(0);
  });
});
