// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SortDirButton, SortDirIcon } from "./SortDir";

afterEach(cleanup);

const arrow = (c: HTMLElement) => c.querySelector("svg")?.getAttribute("class") ?? "";

describe("SortDir", () => {
  it("points down for ascending and up for descending, as Excel and Google Sheets do", () => {
    // Reading down the list the values grow when ascending (A first, smallest first).
    const asc = render(<SortDirIcon dir="asc" />);
    expect(arrow(asc.container)).toContain("lucide-arrow-down");
    cleanup();
    const desc = render(<SortDirIcon dir="desc" />);
    expect(arrow(desc.container)).toContain("lucide-arrow-up");
  });

  it("says what the order is in plain words", () => {
    render(<SortDirButton dir="desc" onToggle={() => {}} />);
    expect(screen.getByRole("button", { name: "Descending: Z to A, largest first" })).toBeTruthy();
  });

  it("the button names the current order and asks for the flip", () => {
    const onToggle = vi.fn();
    render(<SortDirButton dir="asc" onToggle={onToggle} />);
    fireEvent.click(screen.getByRole("button", { name: "Ascending: A to Z, smallest first" }));
    expect(onToggle).toHaveBeenCalledOnce();
  });
});
