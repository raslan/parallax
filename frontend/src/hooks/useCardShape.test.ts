// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
});
const load = () => import("@/hooks/useCardShape");

it("starts videos on 16:9 and the rest on 4:3, whatever else was stored", async () => {
  localStorage.setItem("parallax-card-shape:image", "round");
  const { useCardShape } = await load();
  expect(renderHook(() => useCardShape("video")).result.current).toBe("16:9");
  expect(renderHook(() => useCardShape("image")).result.current).toBe("4:3");
  expect(renderHook(() => useCardShape("mixed")).result.current).toBe("4:3");
});

it("changes one kind everywhere it shows, leaves the others and remembers it", async () => {
  const { setCardShape, useCardShape } = await load();
  const grid = renderHook(() => useCardShape("video"));
  const images = renderHook(() => useCardShape("image"));
  act(() => setCardShape("video", "4:3"));
  expect(grid.result.current).toBe("4:3");
  act(() => setCardShape("image", "16:9"));
  expect(images.result.current).toBe("16:9");
  expect(grid.result.current).toBe("4:3");

  vi.resetModules();
  const again = await load();
  expect(renderHook(() => again.useCardShape("video")).result.current).toBe("4:3");
});
