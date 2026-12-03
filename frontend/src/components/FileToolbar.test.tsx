// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FileToolbar } from "./FileToolbar";

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

afterEach(cleanup);

const base = {
  count: 2,
  noun: "image" as const,
  onAll: vi.fn(),
  onNone: vi.fn(),
  search: "",
  onSearchChange: vi.fn(),
};
const view = (mode: "grid" | "list") => ({
  mode,
  onModeChange: vi.fn(),
  gridSize: 180,
  onGridSizeChange: vi.fn(),
});

describe("FileToolbar", () => {
  it("counts the files and wires All, None and the search", () => {
    const { container } = render(<FileToolbar {...base} dragHint />);
    expect(container.textContent).toContain("2 images · drag to select");
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    fireEvent.click(screen.getByRole("button", { name: "None" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Search images…" }), {
      target: { value: "cat" },
    });
    expect(base.onAll).toHaveBeenCalledOnce();
    expect(base.onNone).toHaveBeenCalledOnce();
    expect(base.onSearchChange).toHaveBeenCalledWith("cat");
    expect(screen.queryByRole("button", { name: "Grid view" })).toBeNull();
  });

  it("says one file in the singular, with no hint unless asked", () => {
    const { container } = render(<FileToolbar {...base} noun="file" count={1} />);
    expect(container.querySelector("span")?.textContent).toBe("1 file");
    expect(screen.getByRole("textbox", { name: "Search files…" })).toBeTruthy();
  });

  // The two wrap to a line as one, so neither is ever left on its own.
  it("keeps the view switch and the card size together, the size only for a grid", () => {
    const { rerender } = render(<FileToolbar {...base} view={view("grid")} />);
    const toggle = screen.getByRole("button", { name: "Grid view" }).parentElement;
    const slider = screen.getByTitle("Card size: 180px");
    expect(slider.parentElement).toBe(toggle?.parentElement);
    rerender(<FileToolbar {...base} view={view("list")} />);
    expect(screen.queryByTitle("Card size: 180px")).toBeNull();
  });
});
