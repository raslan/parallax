// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { SelectionBar } from "./SelectionBar";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const room = () => document.documentElement.style.getPropertyValue("--selection-bar-room");

describe("SelectionBar", () => {
  it("tells the page how much room it covers, until it goes away", () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private report: () => void) {}
        observe() {
          this.report();
        }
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

    const { rerender } = render(bar(2));
    expect(room()).toBe("calc(145px + 1.5rem)");
    rerender(bar(0));
    expect(room()).toBe("");
  });
});
