// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { renderHook, cleanup } from "@testing-library/react";
import type { RefObject } from "react";

const slide = vi.hoisted(() => ({ slideIn: vi.fn() }));
vi.mock("@/lib/slide", () => slide);

import { useFeedStep } from "./useFeedStep";

let panel: HTMLDivElement;
let go: ReturnType<typeof vi.fn<(to: number) => void>>;

beforeEach(() => {
  panel = document.createElement("div");
  document.body.appendChild(panel);
  go = vi.fn<(to: number) => void>();
  slide.slideIn.mockClear();
});
afterEach(() => {
  cleanup();
  panel.remove();
});

type Props = { enabled: boolean; index: number; count: number; file?: string };
function setup(initial: Props) {
  return renderHook(
    (p: Props) =>
      useFeedStep({
        ...p,
        file: p.file ?? `file-${p.index}`,
        panel: { current: panel } as RefObject<HTMLElement | null>,
        go,
      }),
    { initialProps: initial },
  );
}

function press(key: string, target: Element = document.body, init: KeyboardEventInit = {}) {
  const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
}

describe("useFeedStep keys", () => {
  it("ArrowDown steps to the next file and ArrowUp to the previous", () => {
    setup({ enabled: true, index: 1, count: 3 });
    press("ArrowDown");
    expect(go).toHaveBeenLastCalledWith(2);
    press("ArrowUp");
    expect(go).toHaveBeenLastCalledWith(0);
  });

  it("is taken before the player, so a key inside it never reaches the player", () => {
    setup({ enabled: true, index: 0, count: 3 });
    const player = document.createElement("div");
    player.setAttribute("data-ob-player", "");
    panel.appendChild(player);
    const reached = vi.fn();
    player.addEventListener("keydown", reached);
    const e = press("ArrowDown", player);
    expect(go).toHaveBeenCalledWith(1);
    expect(e.defaultPrevented).toBe(true);
    expect(reached).not.toHaveBeenCalled();
  });

  it("does nothing past either end", () => {
    setup({ enabled: true, index: 0, count: 2 });
    press("ArrowUp");
    expect(go).not.toHaveBeenCalled();
    cleanup();
    setup({ enabled: true, index: 1, count: 2 });
    press("ArrowDown");
    expect(go).not.toHaveBeenCalled();
  });

  it("a held key moves one file, not several", () => {
    setup({ enabled: true, index: 0, count: 5 });
    press("ArrowDown", document.body, { repeat: true });
    expect(go).not.toHaveBeenCalled();
  });

  it("leaves a slider or a text box its arrow keys", () => {
    setup({ enabled: true, index: 1, count: 3 });
    const slider = document.createElement("div");
    slider.setAttribute("role", "slider");
    panel.appendChild(slider);
    const e = press("ArrowDown", slider);
    expect(go).not.toHaveBeenCalled();
    expect(e.defaultPrevented).toBe(false);
  });

  it("does nothing when Feed is off", () => {
    setup({ enabled: false, index: 1, count: 3 });
    const e = press("ArrowDown");
    expect(go).not.toHaveBeenCalled();
    expect(e.defaultPrevented).toBe(false);
  });
});

describe("useFeedStep slide", () => {
  it("slides the panel in from below for next and from above for previous", () => {
    const { rerender } = setup({ enabled: true, index: 1, count: 3 });
    expect(slide.slideIn).not.toHaveBeenCalled();
    rerender({ enabled: true, index: 2, count: 3 });
    expect(slide.slideIn).toHaveBeenLastCalledWith(panel, 1);
    rerender({ enabled: true, index: 0, count: 3 });
    expect(slide.slideIn).toHaveBeenLastCalledWith(panel, -1);
  });

  it("does not slide when the list moves the open file to another index", () => {
    const { rerender } = setup({ enabled: true, index: 1, count: 3, file: "same" });
    rerender({ enabled: true, index: 2, count: 4, file: "same" });
    expect(slide.slideIn).not.toHaveBeenCalled();
  });

  it("does not slide when Feed is off", () => {
    const { rerender } = setup({ enabled: false, index: 0, count: 3 });
    rerender({ enabled: false, index: 1, count: 3 });
    expect(slide.slideIn).not.toHaveBeenCalled();
  });
});
