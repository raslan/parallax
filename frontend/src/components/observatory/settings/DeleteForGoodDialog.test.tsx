// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DeleteForGoodDialog } from "./DeleteForGoodDialog";

afterEach(cleanup);

const library = { id: 3, path: "/media/phone", name: "Old phone dump", favorites: 214, names: 9 };

describe("DeleteForGoodDialog", () => {
  it("says what is deleted and confirms only on the button", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(<DeleteForGoodDialog library={library} onConfirm={onConfirm} onCancel={onCancel} />);
    expect(screen.getByText("Delete “Old phone dump” for good?")).toBeTruthy();
    expect(screen.getByText(/214 favorites and 9 folder names/)).toBeTruthy();
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete favorites and names" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("Cancel and Escape cancel", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(<DeleteForGoodDialog library={library} onConfirm={onConfirm} onCancel={onCancel} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
