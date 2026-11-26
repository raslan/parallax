// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Waveform } from "./Waveform";

afterEach(cleanup);

const peaks = Array.from({ length: 1024 }, (_, i) => (i * 7) % 256);
const noop = () => () => {};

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
