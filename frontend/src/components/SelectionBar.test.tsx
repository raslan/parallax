// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { SelectionBar, SelectionResultLead } from "./SelectionBar";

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

  const screen = (desktop: boolean) => {
    vi.stubGlobal("matchMedia", () => ({
      matches: desktop,
      addEventListener() {},
      removeEventListener() {},
    }));
    const onClear = vi.fn();
    const view = render(
      <SelectionBar count={2} onClear={onClear} summary={<span>estimate</span>}>
        <button>Run</button>
      </SelectionBar>,
    );
    const clear = view.getByRole("button", { name: "Clear" });
    const status = view.getByRole("status");
    const run = view.getByRole("button", { name: "Run" });
    return { onClear, clear, status, run, estimate: view.getByText("estimate") };
  };
  const follows = (a: Node, b: Node) =>
    Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

  it("on a phone follows the count with an outlined, icon only Clear, and keeps the rest together", () => {
    const { onClear, clear, status, run, estimate } = screen(false);
    expect(clear.textContent).toBe("");
    expect(clear.classList).toContain("border-input");
    // The first row is the count with Clear to its right; the actions take their own.
    expect(follows(status, clear)).toBe(true);
    expect(follows(clear, run)).toBe(true);
    expect(clear.parentElement).toBe(status.parentElement);
    // Below them the summary starts the row and the actions end it, each in a box of its own,
    // so they keep to the count's left edge and Clear's right edge however they wrap.
    const summaryBox = estimate.parentElement;
    const actions = run.parentElement;
    expect(summaryBox).not.toBe(actions);
    expect(actions?.parentElement).toBe(summaryBox?.parentElement);
    expect(actions?.parentElement?.classList).toContain("basis-full");
    expect(actions?.parentElement).not.toBe(status.parentElement);
    expect(follows(estimate, run)).toBe(true);
    clear.click();
    expect(onClear).toHaveBeenCalledOnce();
  });

  it.each([
    [false, "after:"],
    [true, "→"],
  ])("leads the result with words on a phone and an arrow on desktop (%s)", (desktop, lead) => {
    vi.stubGlobal("matchMedia", () => ({
      matches: desktop,
      addEventListener() {},
      removeEventListener() {},
    }));
    const { container } = render(<SelectionResultLead />);
    expect(container.textContent).toBe(lead);
  });

  it.each([
    [false, "the actions their own row under the count and Clear"],
    [true, "one row"],
  ])("gives a crowded bar on a desktop layout (wide: %s) %s", (wide) => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(min-width: 1024px)" ? wide : true,
      addEventListener() {},
      removeEventListener() {},
    }));
    const { getByRole } = render(
      <SelectionBar count={2} onClear={() => {}} crowded>
        <button>Run</button>
      </SelectionBar>,
    );
    const clear = getByRole("button", { name: "Clear" });
    const run = getByRole("button", { name: "Run" });
    expect(clear.textContent).toBe("Clear");
    expect(run.parentElement?.classList.contains("basis-full")).toBe(!wide);
    expect(follows(wide ? run : clear, wide ? clear : run)).toBe(true);
  });

  it("on desktop keeps one row ending in a worded Clear", () => {
    const { clear, status, run, estimate } = screen(true);
    expect(clear.textContent).toBe("Clear");
    expect(follows(run, clear)).toBe(true);
    expect(new Set([clear, status, run, estimate].map((el) => el.parentElement)).size).toBe(1);
  });
});
