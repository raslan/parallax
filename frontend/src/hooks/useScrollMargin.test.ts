// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook } from "@testing-library/react";
import { useScrollMargin } from "./useScrollMargin";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("useScrollMargin", () => {
  it("forgets the margin when the list takes back its own scroller", () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    const scroller = document.createElement("div");
    const content = { current: document.createElement("div") };
    content.current.getBoundingClientRect = () => ({ top: 240 }) as DOMRect;

    const { result, rerender } = renderHook(({ el }) => useScrollMargin(content, el), {
      initialProps: { el: scroller as HTMLElement | null },
    });
    expect(result.current).toBe(240);
    rerender({ el: null });
    expect(result.current).toBe(0);
  });
});
