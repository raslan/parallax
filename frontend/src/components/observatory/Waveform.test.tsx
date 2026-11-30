// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Waveform } from "./Waveform";

afterEach(cleanup);

const peaks = Array.from({ length: 1024 }, (_, i) => (i * 7) % 256);
const noop = () => () => {};

describe("Waveform bar count", () => {
  const bars = (c: HTMLElement) =>
    (c.querySelector("path")?.getAttribute("d") ?? "").split("M").length - 1;
  const stubWidth = (w: number) => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, value: w });
  };
  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(HTMLElement.prototype, "clientWidth");
  });

  it("uses the fallback count until the width is known", () => {
    const { container } = render(<Waveform peaks={peaks} position={0} duration={60} bars={50} />);
    expect(bars(container)).toBe(50);
  });

  it("fits the count to the width, so a wider waveform gets more bars, not fatter ones", () => {
    stubWidth(800);
    const narrow = render(<Waveform peaks={peaks} position={0} duration={60} />);
    const n = bars(narrow.container);
    cleanup();
    stubWidth(1600);
    const wide = render(<Waveform peaks={peaks} position={0} duration={60} />);
    expect(n).toBe(200);
    expect(bars(wide.container)).toBe(400);
  });
});

describe("Waveform", () => {
  it("draws real peaks as a bar waveform", () => {
    const { container } = render(
      <Waveform peaks={peaks} position={0} duration={60} onSeek={vi.fn()} />,
    );
    expect(container.querySelector('[data-flat="true"]')).toBeNull();
  });

  it("draws a flat placeholder line when the peaks failed or are missing", () => {
    const { container, rerender } = render(
      <Waveform peaks={null} position={0} duration={60} onSeek={vi.fn()} />,
    );
    expect(container.querySelector('[data-flat="true"]')).not.toBeNull();
    rerender(<Waveform peaks={[]} position={0} duration={60} onSeek={vi.fn()} />);
    expect(container.querySelector('[data-flat="true"]')).not.toBeNull();
    // a failed computation answers a flat payload
    rerender(
      <Waveform
        peaks={new Array<number>(1024).fill(0)}
        position={0}
        duration={60}
        onSeek={vi.fn()}
      />,
    );
    expect(container.querySelector('[data-flat="true"]')).not.toBeNull();
  });

  it("has slider semantics and seeks by keyboard", () => {
    const onSeek = vi.fn();
    render(<Waveform peaks={peaks} position={30} duration={60} onSeek={onSeek} />);
    const slider = screen.getByRole("slider", { name: "Seek" });
    expect(slider.getAttribute("aria-valuenow")).toBe("30");
    expect(slider.getAttribute("aria-valuemax")).toBe("60");
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(onSeek).toHaveBeenLastCalledWith(35 / 60);
    fireEvent.keyDown(slider, { key: "ArrowLeft" });
    expect(onSeek).toHaveBeenLastCalledWith(25 / 60);
    fireEvent.keyDown(slider, { key: "Home" });
    expect(onSeek).toHaveBeenLastCalledWith(0);
    fireEvent.keyDown(slider, { key: "End" });
    expect(onSeek).toHaveBeenLastCalledWith(1);
  });

  describe("boundary keys", () => {
    it("an arrow past the end reports the boundary instead of seeking past it", () => {
      const onSeek = vi.fn();
      const onBoundary = vi.fn();
      // 3 s before the end: past it after a 5 s step, but not yet parked at the engine's tail.
      render(
        <Waveform
          peaks={peaks}
          position={237}
          duration={240}
          onSeek={onSeek}
          onBoundary={onBoundary}
        />,
      );
      fireEvent.keyDown(screen.getByRole("slider", { name: "Seek" }), { key: "ArrowRight" });
      expect(onBoundary).toHaveBeenCalledWith("next", false);
      expect(onSeek).not.toHaveBeenCalled();
    });

    it("an arrow at the start reports the boundary as already there", () => {
      const onSeek = vi.fn();
      const onBoundary = vi.fn();
      render(
        <Waveform
          peaks={peaks}
          position={0.2}
          duration={100}
          onSeek={onSeek}
          onBoundary={onBoundary}
        />,
      );
      fireEvent.keyDown(screen.getByRole("slider", { name: "Seek" }), { key: "ArrowLeft" });
      expect(onBoundary).toHaveBeenCalledWith("prev", true);
      expect(onSeek).not.toHaveBeenCalled();
    });

    it("after the first press parks at the engine's tail, the next arrow is already at the end", () => {
      const onSeek = vi.fn();
      const onBoundary = vi.fn();
      // `engine.seek` keeps SEEK_TAIL (1 s) short of the end, so a parked playhead sits there.
      render(
        <Waveform
          peaks={peaks}
          position={99}
          duration={100}
          onSeek={onSeek}
          onBoundary={onBoundary}
        />,
      );
      fireEvent.keyDown(screen.getByRole("slider", { name: "Seek" }), { key: "ArrowRight" });
      expect(onBoundary).toHaveBeenCalledWith("next", true);
    });

    it("a held arrow at the boundary does not step again", () => {
      const onSeek = vi.fn();
      const onBoundary = vi.fn();
      render(
        <Waveform
          peaks={peaks}
          position={0}
          duration={100}
          onSeek={onSeek}
          onBoundary={onBoundary}
        />,
      );
      const slider = screen.getByRole("slider", { name: "Seek" });
      fireEvent.keyDown(slider, { key: "ArrowLeft", repeat: true });
      expect(onBoundary).not.toHaveBeenCalled();
      expect(onSeek).not.toHaveBeenCalled();
    });

    it("an arrow well inside still seeks", () => {
      const onSeek = vi.fn();
      const onBoundary = vi.fn();
      render(
        <Waveform
          peaks={peaks}
          position={50}
          duration={100}
          onSeek={onSeek}
          onBoundary={onBoundary}
        />,
      );
      fireEvent.keyDown(screen.getByRole("slider", { name: "Seek" }), { key: "ArrowRight" });
      expect(onSeek).toHaveBeenLastCalledWith(0.55);
      expect(onBoundary).not.toHaveBeenCalled();
    });
  });

  describe("pointer scrubbing", () => {
    const at = (clientX: number, over: PointerEventInit = {}) =>
      ({ button: 0, clientX, pointerId: 1, ...over }) as const;

    function setup() {
      const onSeek = vi.fn();
      const onScrubStart = vi.fn();
      const onScrubEnd = vi.fn();
      render(
        <Waveform
          peaks={peaks}
          position={0}
          duration={100}
          onSeek={onSeek}
          onScrubStart={onScrubStart}
          onScrubEnd={onScrubEnd}
        />,
      );
      const slider = screen.getByRole("slider", { name: "Seek" });
      slider.getBoundingClientRect = () => ({ left: 0, width: 200 }) as DOMRect;
      return { slider, onSeek, onScrubStart, onScrubEnd };
    }

    it("seeks on press and release and ends the scrub once", () => {
      const { slider, onSeek, onScrubStart, onScrubEnd } = setup();
      fireEvent.pointerDown(slider, at(100));
      expect(onScrubStart).toHaveBeenCalledTimes(1);
      expect(onSeek).toHaveBeenLastCalledWith(0.5);
      fireEvent.pointerUp(slider, at(150));
      expect(onSeek).toHaveBeenLastCalledWith(0.75);
      fireEvent(slider, new Event("lostpointercapture"));
      expect(onScrubEnd).toHaveBeenCalledTimes(1);
    });

    it("a cancelled gesture ends the scrub without seeking", () => {
      const { slider, onSeek, onScrubEnd } = setup();
      fireEvent.pointerDown(slider, at(100));
      onSeek.mockClear();
      fireEvent.pointerCancel(slider, at(0));
      expect(onSeek).not.toHaveBeenCalled();
      expect(onScrubEnd).toHaveBeenCalledTimes(1);
    });

    it("a lost pointer capture ends the scrub too", () => {
      const { slider, onSeek, onScrubEnd } = setup();
      fireEvent.pointerDown(slider, at(100));
      onSeek.mockClear();
      fireEvent(slider, new Event("lostpointercapture"));
      expect(onSeek).not.toHaveBeenCalled();
      expect(onScrubEnd).toHaveBeenCalledTimes(1);
    });

    it("ignores a press with a non-primary button", () => {
      const { slider, onSeek, onScrubStart } = setup();
      fireEvent.pointerDown(slider, at(100, { button: 2 }));
      expect(onScrubStart).not.toHaveBeenCalled();
      expect(onSeek).not.toHaveBeenCalled();
    });
  });

  it("is decoration, not a slider, when it cannot seek", () => {
    render(<Waveform peaks={peaks} position={0} duration={60} subscribe={noop} />);
    expect(screen.queryByRole("slider")).toBeNull();
  });

  it("moves the playhead from the per-frame subscription", () => {
    let push: (pos: number, dur: number) => void = () => {};
    const subscribe = (sink: (pos: number, dur: number) => void) => {
      push = sink;
      return () => {};
    };
    const { container } = render(
      <Waveform peaks={peaks} position={0} duration={100} subscribe={subscribe} onSeek={vi.fn()} />,
    );
    push(25, 100);
    const head = container.querySelector<HTMLElement>("[data-playhead]");
    expect(head?.style.transform).toBe("translateX(25%)");
  });
});
