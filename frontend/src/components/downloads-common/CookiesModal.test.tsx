// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CookiesModal } from "./CookiesModal";

afterEach(cleanup);

function renderModal(value = "") {
  const handlers = { onApply: vi.fn(), onClear: vi.fn(), onClose: vi.fn() };
  render(<CookiesModal open value={value} {...handlers} />);
  return handlers;
}

describe("CookiesModal", () => {
  it("applies the trimmed text and closes", () => {
    const h = renderModal();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "  a cookie line \n" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(h.onApply).toHaveBeenCalledWith("a cookie line");
    expect(h.onClose).toHaveBeenCalledTimes(1);
  });

  // The shared dialog: it leaves on Escape and applies nothing.
  it("closes on Escape without applying", () => {
    const h = renderModal("old");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(h.onClose).toHaveBeenCalledTimes(1);
    expect(h.onApply).not.toHaveBeenCalled();
  });
});
