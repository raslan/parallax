// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { KEY_SEEK_S, seekWithArrows } from "./arrowSeek";

afterEach(() => {
  document.body.innerHTML = "";
});

function player(currentTime: number, duration = 100) {
  const root = document.createElement("div");
  root.setAttribute("data-player", "");
  const video = document.createElement("video");
  Object.defineProperty(video, "duration", { value: duration });
  video.currentTime = currentTime;
  const pause = vi.fn();
  Object.defineProperty(video, "paused", { value: false });
  video.pause = pause;
  root.append(video);
  document.body.append(root);
  return { root, video, pause };
}

function press(target: HTMLElement, key: string, init: KeyboardEventInit = {}) {
  const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  let used = false;
  target.addEventListener(
    "keydown",
    (ev) => {
      used = seekWithArrows(ev, "[data-player]", onEdge);
    },
    { once: true },
  );
  target.dispatchEvent(e);
  return { used, prevented: e.defaultPrevented };
}
const onEdge = vi.fn();

describe("seekWithArrows", () => {
  it("seeks a fixed step each way and keeps the key from the player", () => {
    const { video } = player(50);
    expect(press(video, "ArrowRight")).toEqual({ used: true, prevented: true });
    expect(video.currentTime).toBe(50 + KEY_SEEK_S);
    press(video, "ArrowLeft");
    expect(video.currentTime).toBe(50);
  });

  it("leaves other keys, outside targets and controls with arrows of their own", () => {
    const { root } = player(50);
    const input = document.createElement("input");
    root.append(input);
    expect(press(root, "ArrowUp").used).toBe(false);
    expect(press(input, "ArrowRight").used).toBe(false);
    const outside = document.createElement("div");
    document.body.append(outside);
    expect(press(outside, "ArrowRight").used).toBe(false);
  });

  it("pauses at an edge, then hands the step on", () => {
    const { video, pause } = player(99.8);
    onEdge.mockClear();
    press(video, "ArrowRight");
    expect(pause).toHaveBeenCalled();
    expect(onEdge).not.toHaveBeenCalled();
  });

  it("stops at the edge when nothing handles steps", () => {
    const { video } = player(98);
    const e = new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true });
    video.addEventListener("keydown", (ev) => seekWithArrows(ev, "[data-player]"));
    video.dispatchEvent(e);
    expect(video.currentTime).toBe(100);
  });
});
