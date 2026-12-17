// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ZoomStage } from "./ZoomStage";

afterEach(cleanup);

const stage = (wheel: boolean, onZoomedChange: (zoomed: boolean) => void) =>
  render(
    <ZoomStage wheel={wheel} onZoomedChange={onZoomedChange}>
      <img alt="photo" />
    </ZoomStage>,
  );

const transform = () => screen.getByAltText("photo").parentElement!.style.transform;

describe("ZoomStage", () => {
  it("zooms one gentle step per wheel notch and resets on the way back", async () => {
    const changed = vi.fn();
    stage(true, changed);
    fireEvent.wheel(screen.getByAltText("photo"), { deltaY: -100 });
    await waitFor(() => expect(transform()).toContain("scale(1.105"));
    expect(changed).toHaveBeenLastCalledWith(true);
    fireEvent.wheel(screen.getByAltText("photo"), { deltaY: 100 });
    await waitFor(() => expect(changed).toHaveBeenLastCalledWith(false));
  });

  it("leaves the wheel alone when told to", () => {
    const changed = vi.fn();
    stage(false, changed);
    fireEvent.wheel(screen.getByAltText("photo"), { deltaY: -100 });
    expect(changed).not.toHaveBeenCalled();
  });
});
