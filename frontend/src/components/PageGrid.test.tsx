// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { PageGrid } from "./PageGrid";

let desktop = false;
/** Where the list starts, relative to the top of the page's scroller (negative = scrolled past). */
let listTop = 300;
const scrollBy = vi.fn();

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
    Object.defineProperty(HTMLElement.prototype, prop, { configurable: true, value: 375 });
  }
  for (const prop of ["clientHeight", "offsetHeight"]) {
    Object.defineProperty(HTMLElement.prototype, prop, { configurable: true, value: 600 });
  }
  HTMLElement.prototype.scrollTo = () => {}; // missing in jsdom
});
beforeEach(() => {
  desktop = false;
  listTop = 300;
  scrollBy.mockClear();
  vi.stubGlobal("matchMedia", () => ({
    matches: desktop,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    return { top: this.dataset.testid === "page" ? 0 : listTop } as DOMRect;
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const items = Array.from({ length: 200 }, (_, i) => `row ${i}`);

const page = (resetKey: string) => (
  <div
    data-testid="page"
    style={{ overflowY: "auto" }}
    ref={(el) => {
      if (el) el.scrollBy = scrollBy;
    }}
  >
    <PageGrid
      mode="list"
      items={items}
      getKey={(i) => i}
      itemHeight={50}
      resetKey={resetKey}
      renderItem={(i) => <span>{i}</span>}
    />
  </div>
);

/** The boxes inside the page that scroll on their own. */
const ownScrollers = () =>
  [...screen.getByTestId("page").querySelectorAll<HTMLElement>("div")].filter(
    (el) => el.style.overflow === "auto",
  );

describe("PageGrid", () => {
  it("scrolls with the page on a phone", () => {
    render(page("a"));
    expect(ownScrollers()).toHaveLength(0);
    expect(screen.getByText("row 0")).toBeTruthy();
  });

  it("keeps its own scroller on desktop", () => {
    desktop = true;
    render(page("a"));
    expect(ownScrollers()).toHaveLength(1);
  });

  it("returns to the top of the list on a phone when resetKey changes", () => {
    const { rerender } = render(page("a"));
    listTop = -900;
    rerender(page("a"));
    expect(scrollBy).not.toHaveBeenCalled();
    rerender(page("b"));
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -900 });
  });

  it("leaves the page alone when the top of the list is still in view or below", () => {
    const { rerender } = render(page("a"));
    rerender(page("b"));
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("does not move the page on desktop", () => {
    desktop = true;
    const { rerender } = render(page("a"));
    listTop = -900;
    rerender(page("b"));
    expect(scrollBy).not.toHaveBeenCalled();
  });
});
