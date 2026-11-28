// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { useGridSize } from "./useGridSize";
import { GRID_STORAGE_KEY } from "@/lib/observatoryGrid";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("useGridSize", () => {
  it("starts at the smallest size", () => {
    expect(renderHook(() => useGridSize()).result.current[0]).toBe("s");
  });

  it("remembers the choice for next time", () => {
    const first = renderHook(() => useGridSize());
    act(() => first.result.current[1]("xl"));
    expect(first.result.current[0]).toBe("xl");
    expect(localStorage.getItem(GRID_STORAGE_KEY)).toBe("xl");
    expect(renderHook(() => useGridSize()).result.current[0]).toBe("xl");
  });

  it("ignores a saved value it does not know", () => {
    localStorage.setItem(GRID_STORAGE_KEY, "gigantic");
    expect(renderHook(() => useGridSize()).result.current[0]).toBe("s");
  });

  it("does not take an inherited property name for a size", () => {
    localStorage.setItem(GRID_STORAGE_KEY, "constructor");
    expect(renderHook(() => useGridSize()).result.current[0]).toBe("s");
  });
});
