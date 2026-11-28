// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AliasEditor } from "./AliasEditor";

afterEach(cleanup);

function setup(alias: string | null = null) {
  const onSave = vi.fn();
  render(
    <AliasEditor
      open
      onOpenChange={() => {}}
      folderName="Japan 2023"
      alias={alias}
      onSave={onSave}
    />,
  );
  const input = screen.getByRole<HTMLInputElement>("textbox", { name: "Display name" });
  return { onSave, input };
}

describe("AliasEditor", () => {
  it("says it is a display name only", () => {
    setup();
    expect(screen.getByText("Display name only. Files are not renamed.")).toBeTruthy();
  });

  it("starts from the alias, else the folder name", () => {
    expect(setup("Trip").input.value).toBe("Trip");
    cleanup();
    expect(setup().input.value).toBe("Japan 2023");
  });

  it("saves the trimmed name", () => {
    const { onSave, input } = setup();
    fireEvent.change(input, { target: { value: "   Spring in Kyoto  " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenCalledWith("Spring in Kyoto");
  });

  it("treats an empty or blank name as clearing it", () => {
    const { onSave, input } = setup("Trip");
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenCalledWith(null);
  });

  it("refuses a name over 120 characters", () => {
    const { onSave, input } = setup();
    fireEvent.change(input, { target: { value: "x".repeat(121) } });
    expect(screen.getByRole("alert").textContent).toContain("120");
    const save = screen.getByRole<HTMLButtonElement>("button", { name: "Save" });
    expect(save.disabled).toBe(true);
    fireEvent.click(save);
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "x".repeat(120) } });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("'Use folder name' clears the alias", () => {
    const { onSave } = setup("Trip");
    fireEvent.click(screen.getByRole("button", { name: "Use folder name" }));
    expect(onSave).toHaveBeenCalledWith(null);
  });
});
