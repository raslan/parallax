// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useEntrySort } from "./useEntrySort";

describe("useEntrySort", () => {
  it("starts by name, A to Z", () => {
    const { result } = renderHook(() => useEntrySort());
    expect(result.current.sort).toBe("name");
    expect(result.current.dir).toBe("asc");
  });

  it("each key starts in its own direction", () => {
    const { result } = renderHook(() => useEntrySort());
    act(() => result.current.setSort("size"));
    expect(result.current.dir).toBe("desc");
    act(() => result.current.setSort("extension"));
    expect(result.current.dir).toBe("asc");
  });

  it("the toggle flips the direction, and a new key starts fresh again", () => {
    const { result } = renderHook(() => useEntrySort());
    act(() => result.current.setSort("duration"));
    act(() => result.current.toggleDir());
    expect(result.current.dir).toBe("asc");
    act(() => result.current.toggleDir());
    expect(result.current.dir).toBe("desc");
    act(() => result.current.toggleDir());
    act(() => result.current.setSort("bitrate"));
    expect(result.current.dir).toBe("desc");
  });
});
