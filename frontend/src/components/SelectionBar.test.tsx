// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { SelectionBar } from "./SelectionBar";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const room = () => document.documentElement.style.getPropertyValue("--selection-bar-room");

describe("SelectionBar", () => {
  it("tells the page how much room it covers, as it resizes, until it goes away", () => {
    let resize: ResizeObserverCallback = () => {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: ResizeObserverCallback) {
          resize = callback;
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(145);
    const bar = (count: number) => (
      <SelectionBar count={count} onClear={() => {}}>
        <button>Run</button>
      </SelectionBar>
    );

    const { rerender, getByRole } = render(bar(2));
    expect(room()).toBe("calc(145px + 1.5rem)");
    const entry = { target: getByRole("region"), borderBoxSize: [{ blockSize: 180 }] };
    act(() => resize([entry] as unknown as ResizeObserverEntry[], {} as ResizeObserver));
    expect(room()).toBe("calc(180px + 1.5rem)");
    rerender(bar(0));
    expect(room()).toBe("");
  });
});
