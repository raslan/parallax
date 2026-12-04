// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RadioToggle } from "@/components/RadioToggle";
import { TooltipProvider } from "@/components/ui/tooltip";

vi.mock("@/hooks/useMediaQuery", () => ({
  useMediaQuery: (q: string) => q === "(hover: none)",
}));

afterEach(cleanup);

const setup = (onChange = vi.fn()) => {
  render(
    <TooltipProvider>
      <RadioToggle
        value="a"
        onChange={onChange}
        options={[
          { id: "a", label: "Alpha" },
          { id: "b", label: "Beta", hint: "What the second one does" },
        ]}
      />
    </TooltipProvider>,
  );
  return onChange;
};

describe("RadioToggle hints", () => {
  it("puts the hint on a button of its own, never inside the option", () => {
    setup();
    for (const button of screen.getAllByRole("button")) {
      expect(button.querySelector("button, [role='button']")).toBeNull();
    }
    expect(screen.getAllByRole("button")).toHaveLength(3);
  });

  it("shows the hint on a tap without picking the option", () => {
    const onChange = setup();
    fireEvent.click(screen.getByRole("button", { name: "About this option" }));
    expect(screen.getByText("What the second one does")).toBeDefined();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("still picks the option from the option itself", () => {
    const onChange = setup();
    fireEvent.click(screen.getByRole("button", { name: "Beta" }));
    expect(onChange).toHaveBeenCalledWith("b");
  });
});
