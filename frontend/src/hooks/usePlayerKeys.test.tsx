// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, cleanup } from "@testing-library/react";
import { usePlayerKeys } from "./usePlayerKeys";

let dialog: HTMLDivElement;
let heard: ReturnType<typeof vi.fn<(key: string) => void>>;

const el = (selector: string) => dialog.querySelector<HTMLElement>(selector)!;

function press(key: string, target: Element = document.body, init: KeyboardEventInit = {}) {
  const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
}

beforeEach(() => {
  dialog = document.createElement("div");
  dialog.innerHTML = `
    <button id="bar">bar</button>
    <input id="text" />
    <div role="menu"><div tabindex="0" id="item"></div></div>
    <div class="media-container" tabindex="0">
      <button id="mute">mute</button>
      <div role="slider" tabindex="0" class="media-time-slider-thumb" id="seek"></div>
      <div role="slider" tabindex="0" id="volume"></div>
    </div>`;
  document.body.appendChild(dialog);
  heard = vi.fn<(key: string) => void>();
  el(".media-container").addEventListener("keydown", (e) => {
    if (e.target !== el(".media-container")) return;
    heard(e.key);
    e.preventDefault();
  });
  renderHook(() => usePlayerKeys({ current: dialog }));
});

afterEach(() => {
  cleanup();
  dialog.remove();
});

describe("usePlayerKeys", () => {
  it("hands the player a key pressed elsewhere in the viewer, or with nothing focused", () => {
    for (const target of [dialog, el("#bar"), document.body]) {
      expect(press("m", target).defaultPrevented).toBe(true);
    }
    press(" ", dialog);
    expect(heard.mock.calls.map((c) => c[0])).toEqual(["m", "m", "m", " "]);
  });

  it("leaves Space and Enter to a focused button", () => {
    press(" ", el("#bar"));
    press("Enter", el("#bar"));
    expect(heard).not.toHaveBeenCalled();
  });

  it("takes Space and the vertical arrows from the seek bar, and nothing else from it", () => {
    const slider = vi.fn();
    el("#seek").addEventListener("keydown", slider);
    for (const key of [" ", "ArrowUp", "ArrowDown"]) press(key, el("#seek"));
    expect(heard).toHaveBeenCalledTimes(3);
    expect(slider).not.toHaveBeenCalled();
    press("Home", el("#seek"));
    expect(slider).toHaveBeenCalledTimes(1);
    expect(heard).toHaveBeenCalledTimes(3);
  });

  it("leaves a key to the player's own controls, text boxes, menus and sliders", () => {
    for (const id of ["#mute", "#volume", "#text", "#item"]) press("ArrowUp", el(id));
    press(" ", el("#mute"));
    expect(heard).not.toHaveBeenCalled();
  });

  it("leaves Tab, Escape, browser shortcuts and keys from outside the viewer alone", () => {
    press("Tab", dialog);
    press("Escape", dialog);
    press("f", dialog, { ctrlKey: true });
    press("k", dialog, { metaKey: true });
    const outside = document.body.appendChild(document.createElement("div"));
    press("m", outside);
    outside.remove();
    expect(heard).not.toHaveBeenCalled();
  });

  it("stands back from a key something else already took", () => {
    const take = (e: Event) => e.preventDefault();
    document.addEventListener("keydown", take, true);
    press("ArrowUp", dialog);
    document.removeEventListener("keydown", take, true);
    expect(heard).not.toHaveBeenCalled();
  });
});
