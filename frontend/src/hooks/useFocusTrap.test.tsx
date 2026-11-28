// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { useRef } from "react";
import { useFocusTrap } from "./useFocusTrap";

function Dialog({ onEscape, enabled }: { onEscape?: () => void; enabled?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, { onEscape, enabled });
  return (
    <div>
      <button>outside</button>
      <div ref={ref} tabIndex={-1} data-testid="dialog">
        <button>first</button>
        <button disabled>disabled</button>
        <div hidden>
          <button>hidden</button>
        </div>
        <a href="#x">middle</a>
        <button>last</button>
      </div>
    </div>
  );
}

afterEach(cleanup);

const tab = (shift = false) => fireEvent.keyDown(document, { key: "Tab", shiftKey: shift });

describe("useFocusTrap", () => {
  it("wraps Tab from the last control to the first", () => {
    render(<Dialog />);
    screen.getByText("last").focus();
    tab();
    expect(document.activeElement).toBe(screen.getByText("first"));
  });

  it("wraps Shift+Tab from the first control (or the dialog itself) to the last", () => {
    render(<Dialog />);
    screen.getByText("first").focus();
    tab(true);
    expect(document.activeElement).toBe(screen.getByText("last"));
    screen.getByTestId("dialog").focus();
    tab(true);
    expect(document.activeElement).toBe(screen.getByText("last"));
  });

  it("pulls focus back in when it starts outside the dialog", () => {
    render(<Dialog />);
    screen.getByText("outside").focus();
    tab();
    expect(document.activeElement).toBe(screen.getByText("first"));
  });

  it("leaves Tab between controls to the browser", () => {
    render(<Dialog />);
    screen.getByText("first").focus();
    const e = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    document.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
  });

  it("never lands on a disabled or hidden control", () => {
    render(<Dialog />);
    screen.getByText("last").focus();
    tab();
    tab(true);
    expect(document.activeElement).toBe(screen.getByText("last"));
    expect(document.activeElement).not.toBe(screen.getByText("hidden"));
  });

  it("calls onEscape on Escape, whatever the callback identity", () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = render(<Dialog onEscape={first} />);
    rerender(<Dialog onEscape={second} />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("leaves an Escape that something inside already handled alone", () => {
    const onEscape = vi.fn();
    render(<Dialog onEscape={onEscape} />);
    const handled = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    handled.preventDefault();
    document.dispatchEvent(handled);
    expect(onEscape).not.toHaveBeenCalled();
  });

  it("does nothing while disabled, so a dialog stacked on top owns the keys", () => {
    const onEscape = vi.fn();
    render(<Dialog onEscape={onEscape} enabled={false} />);
    screen.getByText("last").focus();
    tab();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onEscape).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByText("last"));
  });
});
