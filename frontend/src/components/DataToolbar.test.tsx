// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ToolbarSearch } from "./DataToolbar";

afterEach(cleanup);

describe("ToolbarSearch", () => {
  it("reports what is typed, under the label it is given", () => {
    const onChange = vi.fn();
    render(<ToolbarSearch value="" onChange={onChange} label="Filter by file name" />);
    fireEvent.change(screen.getByRole("textbox", { name: "Filter by file name" }), {
      target: { value: "rain" },
    });
    expect(onChange).toHaveBeenCalledWith("rain");
  });

  it("is named by its placeholder when no label is given", () => {
    render(<ToolbarSearch value="" onChange={() => {}} placeholder="Find…" />);
    expect(screen.getByRole("textbox", { name: "Find…" })).toBeTruthy();
  });

  it("shows a clear button only when there is text, and it empties the box", () => {
    const onChange = vi.fn();
    const { rerender } = render(<ToolbarSearch value="" onChange={onChange} />);
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
    rerender(<ToolbarSearch value="rain" onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(onChange).toHaveBeenCalledWith("");
  });

  it("Escape clears the text", () => {
    const onChange = vi.fn();
    render(<ToolbarSearch value="rain" onChange={onChange} />);
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
    expect(onChange).toHaveBeenCalledWith("");
  });

  it("is a plain text box with a Done key: no second native clear control", () => {
    render(<ToolbarSearch value="x" onChange={() => {}} />);
    const box = screen.getByRole("textbox");
    expect(box.getAttribute("type")).toBe("text");
    expect(box.getAttribute("enterkeyhint")).toBe("done");
  });
});
