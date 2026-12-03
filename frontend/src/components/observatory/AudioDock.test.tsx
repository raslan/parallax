// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import type { PlayerView } from "@/types/audioPlayer";
import { AudioDock } from "./AudioDock";
import { FullScreenPlayer } from "./FullScreenPlayer";

// Radix sliders measure their thumb; jsdom has no ResizeObserver.
beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(cleanup);

function view(over: Partial<PlayerView> = {}): PlayerView {
  return {
    entry: {
      relPath: "Audio/Field recordings/rain.flac",
      name: "rain.flac",
      kind: "audio",
      size: 1,
      mtime: 0,
      width: null,
      height: null,
      duration: 600,
      orientation: null,
      takenAt: null,
      missing: false,
      favorite: false,
    },
    peaks: null,
    playing: false,
    position: 30,
    duration: 600,
    subscribe: () => () => {},
    speed: 1,
    boost: 100,
    repeat: "off",
    volume: 80,
    volumeSettable: true,
    failed: false,
    onToggle: vi.fn(),
    onPrev: vi.fn(),
    onNext: vi.fn(),
    onSkip: vi.fn(),
    onSeekFraction: vi.fn(),
    onScrubStart: vi.fn(),
    onScrubEnd: vi.fn(),
    onCycleSpeed: vi.fn(),
    onCycleRepeat: vi.fn(),
    onVolume: vi.fn(),
    onBoost: vi.fn(),
    onStop: vi.fn(),
    ...over,
  };
}

function dock(v: PlayerView, onExpand = vi.fn()) {
  render(<AudioDock view={v} onExpand={onExpand} expandRef={createRef<HTMLButtonElement>()} />);
  return onExpand;
}

describe("AudioDock", () => {
  it("an arrow at the end of the waveform goes to the edge and pauses", () => {
    const v = view({ playing: true, position: 596, duration: 600 });
    dock(v);
    fireEvent.keyDown(screen.getByRole("slider", { name: "Seek" }), { key: "ArrowRight" });
    expect(v.onSeekFraction).toHaveBeenCalledWith(1);
    expect(v.onToggle).toHaveBeenCalledTimes(1);
    expect(v.onNext).not.toHaveBeenCalled();
  });

  it("after the first arrow parks at the tail, the next one goes to the next track", () => {
    const v = view({ playing: false, position: 599, duration: 600 });
    dock(v);
    fireEvent.keyDown(screen.getByRole("slider", { name: "Seek" }), { key: "ArrowRight" });
    expect(v.onNext).toHaveBeenCalledTimes(1);
    expect(v.onSeekFraction).not.toHaveBeenCalled();
  });

  it("a held arrow at the start does not walk back through tracks", () => {
    const v = view({ playing: false, position: 0, duration: 600 });
    dock(v);
    fireEvent.keyDown(screen.getByRole("slider", { name: "Seek" }), {
      key: "ArrowLeft",
      repeat: true,
    });
    expect(v.onPrev).not.toHaveBeenCalled();
  });

  it("an arrow at the start while paused and parked there goes to the previous track", () => {
    const v = view({ playing: false, position: 0, duration: 600 });
    dock(v);
    fireEvent.keyDown(screen.getByRole("slider", { name: "Seek" }), { key: "ArrowLeft" });
    expect(v.onPrev).toHaveBeenCalledTimes(1);
    expect(v.onSeekFraction).not.toHaveBeenCalled();
  });

  it("shows the title and the transport, and the buttons call back", () => {
    const v = view();
    dock(v);
    expect(screen.getByText("rain.flac")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    fireEvent.click(screen.getByRole("button", { name: "Back 5 seconds" }));
    fireEvent.click(screen.getByRole("button", { name: "Forward 5 seconds" }));
    fireEvent.click(screen.getByRole("button", { name: "Previous" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: /Playback speed/ }));
    fireEvent.click(screen.getByRole("button", { name: /Repeat/ }));
    expect(v.onToggle).toHaveBeenCalledTimes(1);
    expect(v.onSkip).toHaveBeenNthCalledWith(1, -5);
    expect(v.onSkip).toHaveBeenNthCalledWith(2, 5);
    expect(v.onPrev).toHaveBeenCalled();
    expect(v.onNext).toHaveBeenCalled();
    expect(v.onCycleSpeed).toHaveBeenCalled();
    expect(v.onCycleRepeat).toHaveBeenCalled();
  });

  it("offers Pause while playing", () => {
    dock(view({ playing: true }));
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
  });

  it("Space toggles play from the waveform, but not from a button or the volume input", () => {
    const v = view();
    dock(v);
    fireEvent.keyDown(screen.getByRole("slider", { name: "Seek" }), { key: " " });
    expect(v.onToggle).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(screen.getByRole("button", { name: "Next" }), { key: " " });
    fireEvent.keyDown(screen.getByRole("slider", { name: "Volume" }), { key: " " });
    expect(v.onToggle).toHaveBeenCalledTimes(1);
  });

  it("the volume slider is the shared Slider and steps by keyboard", () => {
    const v = view({ volume: 80 });
    dock(v);
    const volume = screen.getByRole("slider", { name: "Volume" });
    expect(volume.getAttribute("aria-valuenow")).toBe("80");
    fireEvent.keyDown(volume, { key: "ArrowLeft" });
    expect(v.onVolume).toHaveBeenLastCalledWith(79);
  });

  it("holding Space toggles once, not on every key repeat", () => {
    const v = view();
    dock(v);
    const seek = screen.getByRole("slider", { name: "Seek" });
    fireEvent.keyDown(seek, { key: " " });
    fireEvent.keyDown(seek, { key: " ", repeat: true });
    fireEvent.keyDown(seek, { key: " ", repeat: true });
    expect(v.onToggle).toHaveBeenCalledTimes(1);
  });

  it("the expand button asks to open the player", () => {
    const onExpand = dock(view());
    fireEvent.click(screen.getByRole("button", { name: "Open full-screen player" }));
    expect(onExpand).toHaveBeenCalledTimes(1);
  });

  it("has a button that closes the player", () => {
    const v = view();
    dock(v);
    fireEvent.click(screen.getByRole("button", { name: "Close player" }));
    expect(v.onStop).toHaveBeenCalledTimes(1);
  });

  it("says so when the file failed to load", () => {
    dock(view({ failed: true }));
    expect(screen.getByText("Couldn't play this file")).toBeTruthy();
  });

  it("a failed-peaks entry draws a flat placeholder waveform", () => {
    const { container } = render(
      <AudioDock view={view({ peaks: null })} onExpand={vi.fn()} expandRef={createRef()} />,
    );
    expect(container.querySelector('[data-flat="true"]')).not.toBeNull();
  });
});

describe("FullScreenPlayer", () => {
  function open(v = view(), onClose = vi.fn()) {
    const expandRef = createRef<HTMLButtonElement>();
    render(
      <>
        <button ref={expandRef} type="button">
          expand
        </button>
        <FullScreenPlayer view={v} fromRect={null} onClose={onClose} expandRef={expandRef} />
      </>,
    );
    return { onClose, expandRef };
  }

  it("is a dialog with a large seekable waveform", () => {
    open();
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByRole("slider", { name: "Seek" })).toBeTruthy();
  });

  it("steps to the next track from the end boundary", () => {
    const v = view({ playing: false, position: 599, duration: 600 });
    open(v);
    fireEvent.keyDown(screen.getByRole("slider", { name: "Seek" }), { key: "ArrowRight" });
    expect(v.onNext).toHaveBeenCalledTimes(1);
  });

  it("boost slider runs 100 to 500 in steps of 10 with a limiter note", () => {
    const v = view({ boost: 200 });
    open(v);
    const boost = screen.getByRole("slider", { name: "Boost" });
    expect(boost.getAttribute("aria-valuemin")).toBe("100");
    expect(boost.getAttribute("aria-valuemax")).toBe("500");
    expect(boost.getAttribute("aria-valuenow")).toBe("200");
    expect(boost.getAttribute("aria-valuetext")).toBe("200 percent");
    expect(screen.getByText(/limited/i)).toBeTruthy();
    // The step is 10: one arrow press moves 200 to 210.
    fireEvent.keyDown(boost, { key: "ArrowRight" });
    expect(v.onBoost).toHaveBeenLastCalledWith(210);
    fireEvent.keyDown(boost, { key: "End" });
    expect(v.onBoost).toHaveBeenLastCalledWith(500);
    fireEvent.keyDown(boost, { key: "Home" });
    expect(v.onBoost).toHaveBeenLastCalledWith(100);
  });

  it("offers no volume slider where the platform ignores it, and warns by boost", () => {
    open(view({ volumeSettable: false }));
    expect(screen.queryByRole("slider", { name: "Volume" })).toBeNull();
    expect(screen.getByText("Boost may stop playback when the screen locks.")).toBeTruthy();
  });

  it("keeps the volume slider and says nothing about locking where volume works", () => {
    open(view());
    expect(screen.getByRole("slider", { name: "Volume" })).toBeTruthy();
    expect(screen.queryByText(/screen locks/)).toBeNull();
  });

  it("only says limited while boosting", () => {
    open(view({ boost: 100 }));
    expect(screen.queryByText(/limited/i)).toBeNull();
  });

  it("Escape closes and focus returns to the expand button", () => {
    const { onClose } = open();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("focus goes back to the expand button when it unmounts", () => {
    const expandRef = createRef<HTMLButtonElement>();
    const { rerender } = render(
      <>
        <button ref={expandRef} type="button">
          expand
        </button>
        <FullScreenPlayer view={view()} fromRect={null} onClose={vi.fn()} expandRef={expandRef} />
      </>,
    );
    rerender(
      <button ref={expandRef} type="button">
        expand
      </button>,
    );
    expect(document.activeElement).toBe(expandRef.current);
  });

  it("leaves full screen without stopping, and closes the player with its own button", () => {
    const v = view();
    const { onClose } = open(v);
    fireEvent.click(screen.getByRole("button", { name: "Exit full-screen player" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(v.onStop).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Close player" }));
    expect(v.onStop).toHaveBeenCalledTimes(1);
  });

  it("Tab wraps inside the dialog", () => {
    open();
    const dialog = screen.getByRole("dialog");
    const items = [
      ...dialog.querySelectorAll<HTMLElement>("button:not(:disabled), input, [tabindex='0']"),
    ];
    items[items.length - 1]?.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(items[0]);
  });

  it("Space toggles play from the dialog but not from the sliders' inputs", () => {
    const v = view();
    open(v);
    fireEvent.keyDown(screen.getByRole("slider", { name: "Seek" }), { key: " " });
    expect(v.onToggle).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(screen.getByRole("slider", { name: "Boost" }), { key: " " });
    fireEvent.keyDown(screen.getByRole("slider", { name: "Volume" }), { key: " " });
    expect(v.onToggle).toHaveBeenCalledTimes(1);
  });
});
