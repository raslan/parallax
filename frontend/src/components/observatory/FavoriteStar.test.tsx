// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FavoriteStar } from "./FavoriteStar";

afterEach(cleanup);

describe("FavoriteStar", () => {
  it("is a pressed-state button named after the item", () => {
    render(<FavoriteStar favorite label="ramen.jpg" onToggle={() => {}} />);
    const star = screen.getByRole("button", { name: "Favorite ramen.jpg" });
    expect(star.getAttribute("aria-pressed")).toBe("true");
  });

  it("toggles on click without reaching the tile around it", () => {
    const onToggle = vi.fn();
    const outer = vi.fn();
    render(
      <div onClick={outer} onKeyDown={outer}>
        <FavoriteStar favorite={false} label="a.jpg" onToggle={onToggle} />
      </div>,
    );
    const star = screen.getByRole("button", { name: "Favorite a.jpg" });
    expect(star.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(star);
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(outer).not.toHaveBeenCalled();
  });

  it("keeps Space and Enter to itself, so the audio Space handler never sees them", () => {
    const outer = vi.fn();
    render(
      <div onKeyDown={outer}>
        <FavoriteStar favorite={false} label="a.jpg" onToggle={() => {}} />
      </div>,
    );
    const star = screen.getByRole("button", { name: "Favorite a.jpg" });
    fireEvent.keyDown(star, { key: " " });
    fireEvent.keyDown(star, { key: "Enter" });
    expect(outer).not.toHaveBeenCalled();
  });

  it("reveals on hover and focus, and always on touch", () => {
    render(<FavoriteStar favorite={false} label="a.jpg" onToggle={() => {}} reveal />);
    const cls = screen.getByRole("button", { name: "Favorite a.jpg" }).className;
    expect(cls).toContain("touch:opacity-100");
    expect(cls).toContain("focus-visible:opacity-100");
  });
});
