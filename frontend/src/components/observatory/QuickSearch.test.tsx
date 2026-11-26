// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QuickSearch } from "./QuickSearch";

afterEach(cleanup);

describe("QuickSearch", () => {
  it("reports what is typed", () => {
    const onChange = vi.fn();
    render(<QuickSearch value="" onChange={onChange} />);
    fireEvent.change(screen.getByRole("textbox", { name: "Filter by file name" }), {
      target: { value: "rain" },
    });
    expect(onChange).toHaveBeenCalledWith("rain");
  });

  it("shows a clear button only when there is text, and it empties the box", () => {
    const onChange = vi.fn();
    const { rerender } = render(<QuickSearch value="" onChange={onChange} />);
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
    rerender(<QuickSearch value="rain" onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(onChange).toHaveBeenCalledWith("");
  });

  it("Escape clears the text", () => {
    const onChange = vi.fn();
    render(<QuickSearch value="rain" onChange={onChange} />);
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
    expect(onChange).toHaveBeenCalledWith("");
  });

  it("is a plain text box: no second native clear control", () => {
    render(<QuickSearch value="x" onChange={() => {}} />);
    expect(screen.getByRole("textbox").getAttribute("type")).toBe("text");
  });
});
