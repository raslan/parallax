// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup, fireEvent } from "@testing-library/react";

const player = vi.hoisted(() => ({
  store: { paused: true, controlsVisible: true, play: vi.fn(), toggleControls: vi.fn() },
  tap: undefined as ((e: PointerEvent) => void) | undefined,
  options: undefined as unknown,
}));
vi.mock("@videojs/react", () => ({
  usePlayer: () => player.store,
  useTapGesture: (tap: (e: PointerEvent) => void, options: unknown) => {
    player.tap = tap;
    player.options = options;
  },
}));

import { TapToPlay } from "./TapToPlay";

function tap(from = { x: 100, y: 100 }, to = from) {
  fireEvent(window, new MouseEvent("pointerdown", { clientX: from.x, clientY: from.y }));
  player.tap!({ clientX: to.x, clientY: to.y } as PointerEvent);
}

beforeEach(() => {
  Object.assign(player.store, { paused: true, controlsVisible: true });
  player.store.play = vi.fn().mockResolvedValue(undefined);
  player.store.toggleControls = vi.fn();
  render(<TapToPlay />);
});
afterEach(cleanup);

describe("TapToPlay", () => {
  it("takes the touch tap over the whole picture, so double taps stay the player's", () => {
    expect(player.options).toEqual({ pointer: "touch", region: "center" });
  });

  it("plays a paused video", () => {
    tap();
    expect(player.store.play).toHaveBeenCalledTimes(1);
    expect(player.store.toggleControls).not.toHaveBeenCalled();
  });

  it("shows or hides the controls of a playing video, without pausing it", () => {
    player.store.paused = false;
    tap();
    expect(player.store.toggleControls).toHaveBeenLastCalledWith(false);
    player.store.controlsVisible = false;
    tap();
    expect(player.store.toggleControls).toHaveBeenLastCalledWith(true);
    expect(player.store.play).not.toHaveBeenCalled();
  });

  it("does not start a video at the end of a short drag", () => {
    tap({ x: 100, y: 100 }, { x: 100, y: 130 });
    expect(player.store.play).not.toHaveBeenCalled();
  });
});
