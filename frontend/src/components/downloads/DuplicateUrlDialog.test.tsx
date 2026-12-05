// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DuplicateUrlDialog } from "./DuplicateUrlDialog";

afterEach(cleanup);

function renderDialog(urls: string[]) {
  const handlers = { onConfirm: vi.fn(), onCancel: vi.fn() };
  render(<DuplicateUrlDialog urls={urls} {...handlers} />);
  return handlers;
}

describe("DuplicateUrlDialog", () => {
  it("shows nothing without duplicates", () => {
    renderDialog([]);
    expect(screen.queryByText("Already in queue")).toBeNull();
  });

  it("lists the duplicates and reports the choice", () => {
    const h = renderDialog(["https://example.com/a", "https://example.com/b"]);
    expect(screen.getByText("2 URLs were already submitted:")).toBeTruthy();
    expect(screen.getByText("https://example.com/b")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Download anyway" }));
    expect(h.onConfirm).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(h.onCancel).toHaveBeenCalledTimes(1);
  });

  // The shared dialog: Escape leaves it, and leaving never downloads.
  it("cancels on Escape", () => {
    const h = renderDialog(["https://example.com/a"]);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(h.onCancel).toHaveBeenCalledTimes(1);
    expect(h.onConfirm).not.toHaveBeenCalled();
  });
});
