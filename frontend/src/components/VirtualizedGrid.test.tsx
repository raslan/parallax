// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { VirtualizedGrid } from "./VirtualizedGrid";

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  for (const prop of ["clientWidth", "offsetWidth"]) {
    Object.defineProperty(HTMLElement.prototype, prop, { configurable: true, value: 1000 });
  }
  for (const prop of ["clientHeight", "offsetHeight"]) {
    Object.defineProperty(HTMLElement.prototype, prop, { configurable: true, value: 600 });
  }
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 1000,
      bottom: 600,
      width: 1000,
      height: 600,
    }) as DOMRect;
});
afterEach(cleanup);

const items = Array.from({ length: 200 }, (_, i) => ({ id: `k${i}` }));

function scroller() {
  const el = document.createElement("div");
  el.scrollTo = vi.fn() as unknown as typeof el.scrollTo;
  return el;
}

const grid = (el: HTMLElement, key: string | null, list = items) => (
  <VirtualizedGrid
    mode="list"
    items={list}
    getKey={(i) => i.id}
    itemHeight={50}
    scrollElement={el}
    scrollToKey={key}
    renderItem={(i) => <span>{i.id}</span>}
  />
);

describe("VirtualizedGrid scrollToKey", () => {
  it("scrolls the row holding the key into view, once per value", () => {
    const el = scroller();
    const { rerender } = render(grid(el, "k150"));
    expect(el.scrollTo).toHaveBeenCalled();
    const calls = vi.mocked(el.scrollTo).mock.calls.length;
    rerender(grid(el, "k150", items.slice())); // new array, same key: leave the user's scroll alone
    expect(vi.mocked(el.scrollTo).mock.calls.length).toBe(calls);
    rerender(grid(el, "k20"));
    expect(vi.mocked(el.scrollTo).mock.calls.length).toBeGreaterThan(calls);
  });

  it("does not scroll without a key, or for a key that is not in the list", () => {
    const el = scroller();
    const { rerender } = render(grid(el, null));
    const baseline = vi.mocked(el.scrollTo).mock.calls.length; // the virtualizer's own start
    rerender(grid(el, "nope"));
    expect(vi.mocked(el.scrollTo).mock.calls.length).toBe(baseline);
  });

  it("scrolls again after the key was cleared and set again", () => {
    const el = scroller();
    const { rerender } = render(grid(el, "k150"));
    const calls = vi.mocked(el.scrollTo).mock.calls.length;
    rerender(grid(el, null));
    rerender(grid(el, "k150"));
    expect(vi.mocked(el.scrollTo).mock.calls.length).toBeGreaterThan(calls);
  });
});
