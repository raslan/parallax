import { vi } from "vitest";

/**
 * jsdom has no layout, so a virtualised list would draw nothing: gives every element a size.
 * Call from `beforeAll` in a jsdom test.
 */
export function stubLayout({ width = 375, height = 600 } = {}) {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  for (const prop of ["clientWidth", "offsetWidth"]) {
    Object.defineProperty(HTMLElement.prototype, prop, { configurable: true, value: width });
  }
  for (const prop of ["clientHeight", "offsetHeight"]) {
    Object.defineProperty(HTMLElement.prototype, prop, { configurable: true, value: height });
  }
  HTMLElement.prototype.scrollTo = () => {}; // missing in jsdom
}
