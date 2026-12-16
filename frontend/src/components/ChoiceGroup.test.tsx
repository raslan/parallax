// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ChoiceGroup } from "./ChoiceGroup";

afterEach(cleanup);

const OPTIONS = [
  { value: false, label: "Video" },
  { value: true, label: "Audio only" },
];

function setup(value: boolean) {
  const onChange = vi.fn();
  render(<ChoiceGroup label="Mode" value={value} options={OPTIONS} onChange={onChange} />);
  return onChange;
}

describe("ChoiceGroup", () => {
  it("says which choice is picked, not only by colour", () => {
    setup(true);
    expect(screen.getByRole("radio", { name: "Audio only" }).getAttribute("aria-checked")).toBe(
      "true",
    );
    expect(screen.getByRole("radio", { name: "Video" }).getAttribute("aria-checked")).toBe("false");
  });

  it("hands back the option's own value", () => {
    const onChange = setup(false);
    fireEvent.click(screen.getByRole("radio", { name: "Audio only" }));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("cannot be left with nothing picked", () => {
    const onChange = setup(false);
    fireEvent.click(screen.getByRole("radio", { name: "Video" }));
    expect(onChange).not.toHaveBeenCalled();
  });
});
