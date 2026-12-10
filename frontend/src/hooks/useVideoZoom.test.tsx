// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { useVideoZoom } from "./useVideoZoom";

function Box({ wheel, onZoomedChange }: { wheel: boolean; onZoomedChange: (z: boolean) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useVideoZoom(ref, true, wheel, onZoomedChange);
  return (
    <div ref={ref} data-testid="box">
      <video data-testid="video" />
      <button data-testid="button" />
    </div>
  );
}

afterEach(cleanup);

describe("useVideoZoom", () => {
  it("the wheel zooms the picture and reports zoomed, and zooming back out resets it", () => {
    const changed = vi.fn();
    render(<Box wheel onZoomedChange={changed} />);
    const video = screen.getByTestId("video");
    fireEvent.wheel(video, { deltaY: -300 });
    expect(video.style.transform).toContain("scale(");
    expect(changed).toHaveBeenLastCalledWith(true);
    fireEvent.wheel(video, { deltaY: 3000 });
    expect(video.style.transform).toBe("");
    expect(changed).toHaveBeenLastCalledWith(false);
  });

  it("does not zoom when the wheel is off, or over a control", () => {
    const changed = vi.fn();
    const { rerender } = render(<Box wheel={false} onZoomedChange={changed} />);
    fireEvent.wheel(screen.getByTestId("video"), { deltaY: -300 });
    expect(screen.getByTestId("video").style.transform).toBe("");
    rerender(<Box wheel onZoomedChange={changed} />);
    fireEvent.wheel(screen.getByTestId("button"), { deltaY: -300 });
    expect(screen.getByTestId("video").style.transform).toBe("");
    expect(changed).not.toHaveBeenCalled();
  });

  it("leaving while zoomed tells the viewer it is no longer zoomed", () => {
    const changed = vi.fn();
    const { unmount } = render(<Box wheel onZoomedChange={changed} />);
    fireEvent.wheel(screen.getByTestId("video"), { deltaY: -300 });
    unmount();
    expect(changed).toHaveBeenLastCalledWith(false);
  });
});
