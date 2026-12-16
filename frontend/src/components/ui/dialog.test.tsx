// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Dialog, DialogContent, DialogTitle } from "./dialog";

afterEach(cleanup);

function Harness({ autoFocusField = false }: { autoFocusField?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Rename…</button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent onClose={() => setOpen(false)}>
          <DialogTitle>Rename file</DialogTitle>
          <input aria-label="Name" autoFocus={autoFocusField} />
        </DialogContent>
      </Dialog>
    </>
  );
}

function open(props?: { autoFocusField?: boolean }) {
  render(<Harness {...props} />);
  const opener = screen.getByRole("button", { name: "Rename…" });
  opener.focus();
  fireEvent.click(opener);
  return opener;
}

describe("Dialog", () => {
  it("is a named dialog with a named close button", () => {
    open();
    expect(screen.getByRole("dialog", { name: "Rename file" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Close" })).toBeDefined();
  });

  it("takes focus itself, so no field raises a phone's keyboard unasked", () => {
    open();
    expect(document.activeElement).toBe(screen.getByRole("dialog"));
  });

  it("leaves focus on a field that asked for it", () => {
    open({ autoFocusField: true });
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Name" }));
  });

  it("closes on Escape and gives focus back to what opened it", async () => {
    const opener = open({ autoFocusField: true });
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });
});
