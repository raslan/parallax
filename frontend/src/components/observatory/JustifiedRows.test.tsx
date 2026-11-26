// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { JustifiedRows } from "./JustifiedRows";

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  // jsdom has no layout: give every element a 1000 x 600 box.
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

const items = Array.from({ length: 7000 }, (_, i) => ({ id: `i${i}`, aspect: 1.5 }));

describe("JustifiedRows", () => {
  it("renders only the visible rows of 7,000 items", () => {
    render(
      <div style={{ overflowY: "auto" }}>
        <JustifiedRows
          items={items}
          rowHeight={200}
          gap={8}
          renderItem={(item) => <span data-testid="cell">{item.id}</span>}
        />
      </div>,
    );
    const cells = screen.getAllByTestId("cell");
    expect(cells.length).toBeGreaterThan(0);
    expect(cells.length).toBeLessThan(120);
    expect(screen.getByText("i0")).toBeTruthy();
    expect(screen.queryByText("i6999")).toBeNull();
  });

  it("fires onNearEnd once per items.length, whatever the callback identity", () => {
    const calls = vi.fn();
    const ui = (n: number) => (
      <div style={{ overflowY: "auto" }}>
        <JustifiedRows
          items={items.slice(0, n)}
          rowHeight={200}
          gap={8}
          renderItem={() => <span />}
          onNearEnd={() => calls()}
        />
      </div>
    );
    const { rerender } = render(ui(20));
    expect(calls).toHaveBeenCalledTimes(1);
    rerender(ui(20));
    rerender(ui(20));
    expect(calls).toHaveBeenCalledTimes(1);
    rerender(ui(40));
    expect(calls).toHaveBeenCalledTimes(2);
  });

  it("fires again after the list is emptied and refilled at the same length", () => {
    const calls = vi.fn();
    const ui = (list: typeof items) => (
      <div style={{ overflowY: "auto" }}>
        <JustifiedRows
          items={list}
          rowHeight={200}
          gap={8}
          renderItem={() => <span />}
          onNearEnd={calls}
        />
      </div>
    );
    const { rerender } = render(ui(items.slice(0, 20)));
    expect(calls).toHaveBeenCalledTimes(1);
    rerender(ui([]));
    rerender(ui(items.slice(100, 120)));
    expect(calls).toHaveBeenCalledTimes(2);
  });

  it("fires again on a direct same-length list swap", () => {
    const calls = vi.fn();
    const ui = (list: typeof items) => (
      <div style={{ overflowY: "auto" }}>
        <JustifiedRows
          items={list}
          rowHeight={200}
          gap={8}
          renderItem={() => <span />}
          onNearEnd={calls}
        />
      </div>
    );
    const { rerender } = render(ui(items.slice(0, 20)));
    expect(calls).toHaveBeenCalledTimes(1);
    rerender(ui(items.slice(100, 120)));
    expect(calls).toHaveBeenCalledTimes(2);
  });

  it("renders nothing for no items", () => {
    render(
      <div style={{ overflowY: "auto" }}>
        <JustifiedRows items={[]} rowHeight={200} gap={8} renderItem={() => <span>x</span>} />
      </div>,
    );
    expect(screen.queryByText("x")).toBeNull();
  });
});
