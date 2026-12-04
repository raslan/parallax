// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TapHint } from "@/components/TapHint";

const device = vi.hoisted(() => ({ hovers: true }));
vi.mock("@/hooks/useMediaQuery", () => ({
  useMediaQuery: (q: string) => q === "(hover: none)" && !device.hovers,
}));

beforeEach(() => {
  device.hovers = true;
});
afterEach(cleanup);

describe("TapHint with a mouse", () => {
  it("leaves the element exactly as it is", () => {
    const { container } = render(
      <TapHint content="the whole name">
        <p title="the whole name">the who…</p>
      </TapHint>,
    );
    expect(container.innerHTML).toBe('<p title="the whole name">the who…</p>');
  });

  it("leaves a disabled button unwrapped", () => {
    const { container } = render(
      <TapHint content="Select two files">
        <button type="button" disabled>
          Merge
        </button>
      </TapHint>,
    );
    expect(container.firstElementChild?.tagName).toBe("BUTTON");
  });
});

describe("TapHint on a screen without hover", () => {
  beforeEach(() => {
    device.hovers = false;
  });

  it("shows the content on a tap, without passing the tap on", () => {
    const outer = vi.fn();
    render(
      <div onClick={outer}>
        <TapHint content="the whole name">
          <p>the who…</p>
        </TapHint>
      </div>,
    );
    expect(screen.queryByText("the whole name")).toBeNull();
    fireEvent.click(screen.getByText("the who…"));
    fireEvent.click(screen.getByText("the whole name"));
    expect(outer).not.toHaveBeenCalled();
  });

  it("does not move focus to what it opens", () => {
    render(
      <TapHint content="the whole name">
        <p>the who…</p>
      </TapHint>,
    );
    fireEvent.click(screen.getByText("the who…"));
    expect(document.activeElement).toBe(document.body);
  });

  it("explains a disabled button, which takes no tap itself", () => {
    render(
      <TapHint content="Select two files">
        <button type="button" disabled>
          Merge
        </button>
      </TapHint>,
    );
    const wrapper = screen.getByRole("button", { name: "Merge" }).parentElement!;
    expect(wrapper.tagName).toBe("SPAN");
    fireEvent.click(wrapper);
    expect(screen.getByText("Select two files")).toBeDefined();
  });

  it("does nothing when there is nothing to show", () => {
    const { container } = render(
      <TapHint content={undefined}>
        <button type="button">Merge</button>
      </TapHint>,
    );
    expect(container.innerHTML).toBe('<button type="button">Merge</button>');
  });
});
