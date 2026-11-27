// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup, act } from "@testing-library/react";
import { useRef } from "react";
import { useScrollMargin } from "./useScrollMargin";

const observed: Element[] = [];
let fire: () => void = () => {};

beforeEach(() => {
  observed.length = 0;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(cb: () => void) {
        fire = cb;
      }
      observe(el: Element) {
        observed.push(el);
      }
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Probe({ scroller, out }: { scroller: HTMLElement | null; out: (n: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  out(useScrollMargin(ref, scroller));
  return (
    <section>
      <div ref={ref} />
    </section>
  );
}

describe("useScrollMargin", () => {
  it("is zero without a scroller", () => {
    const out = vi.fn();
    render(<Probe scroller={null} out={out} />);
    expect(out).toHaveBeenLastCalledWith(0);
  });

  it("measures the content's offset in the scroller, and again when something above resizes", () => {
    const scroller = document.createElement("div");
    scroller.getBoundingClientRect = () => ({ top: 10 }) as DOMRect;
    scroller.scrollTop = 30;
    let top = 150;
    const proto = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(() => ({ top }) as DOMRect);
    const out = vi.fn();
    render(<Probe scroller={scroller} out={out} />);
    expect(out).toHaveBeenLastCalledWith(170); // 150 - 10 + 30
    top = 190;
    act(() => fire());
    expect(out).toHaveBeenLastCalledWith(210);
    proto.mockRestore();
  });

  it("watches the scroller and every ancestor between it and the content", () => {
    const scroller = document.createElement("div");
    scroller.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
    render(<Probe scroller={scroller} out={() => {}} />);
    const tags = observed.map((el) => el.tagName);
    expect(observed).toContain(scroller);
    expect(tags).toContain("SECTION");
  });
});
