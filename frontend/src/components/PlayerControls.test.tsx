// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, cleanup, act } from "@testing-library/react";

// The slice of the Video.js store the bridge uses. A paused video refuses to hide its controls.
const listeners = new Set<() => void>();
const store = {
  target: {} as object | null,
  paused: false,
  controlsVisible: true,
  toggleControls: vi.fn((show: boolean) => {
    set(show || store.paused);
    return store.controlsVisible;
  }),
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
function set(visible: boolean) {
  store.controlsVisible = visible;
  listeners.forEach((l) => l());
}

vi.mock("@videojs/react", () => ({ usePlayer: () => store }));

import { PlayerControls } from "@/components/PlayerControls";

beforeEach(() => {
  Object.assign(store, { target: {}, paused: false, controlsVisible: true });
  store.toggleControls.mockClear();
  listeners.clear();
});
afterEach(cleanup);

const noRequest = null;

describe("PlayerControls", () => {
  it("hides the controls at the start when asked, and says so", () => {
    const onVisibleChange = vi.fn();
    render(<PlayerControls startHidden request={noRequest} onVisibleChange={onVisibleChange} />);
    expect(store.toggleControls).toHaveBeenCalledWith(false);
    expect(onVisibleChange).toHaveBeenLastCalledWith(false);
  });

  it("leaves them alone otherwise and follows the player's own changes", () => {
    const onVisibleChange = vi.fn();
    render(
      <PlayerControls startHidden={false} request={noRequest} onVisibleChange={onVisibleChange} />,
    );
    expect(store.toggleControls).not.toHaveBeenCalled();
    expect(onVisibleChange).toHaveBeenLastCalledWith(true);
    act(() => set(false));
    expect(onVisibleChange).toHaveBeenLastCalledWith(false);
  });

  it("waits for the player to be attached to its video", () => {
    store.target = null;
    const onVisibleChange = vi.fn();
    render(<PlayerControls startHidden request={noRequest} onVisibleChange={onVisibleChange} />);
    expect(store.toggleControls).not.toHaveBeenCalled();
    store.target = {};
    act(() => set(true));
    expect(store.toggleControls).toHaveBeenCalledWith(false);
    expect(onVisibleChange).toHaveBeenLastCalledWith(false);
  });

  it("acts on a new request only, and reports what the player did with it", () => {
    const onVisibleChange = vi.fn();
    const props = { startHidden: false, onVisibleChange };
    const { rerender } = render(<PlayerControls {...props} request={{ show: true, nonce: 1 }} />);
    // The request that was already there when this player mounted belonged to an earlier one.
    expect(store.toggleControls).not.toHaveBeenCalled();
    store.paused = true;
    onVisibleChange.mockClear();
    rerender(<PlayerControls {...props} request={{ show: false, nonce: 2 }} />);
    expect(store.toggleControls).toHaveBeenCalledWith(false);
    expect(onVisibleChange).toHaveBeenLastCalledWith(true);
  });
});
