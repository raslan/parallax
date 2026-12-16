// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ConfirmProvider } from "@/components/ConfirmProvider";
import { ScanMissingBar } from "@/components/browse/ScanMissingBar";

afterEach(cleanup);

function renderBar(count: number, onScan = vi.fn(), running = false) {
  render(
    <ConfirmProvider>
      <ScanMissingBar
        count={count}
        what="a visual fingerprint"
        where="this folder"
        running={running}
        onScan={onScan}
      />
    </ConfirmProvider>,
  );
  return onScan;
}

describe("ScanMissingBar", () => {
  it("is gone when nothing is missing", () => {
    renderBar(0);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("names the count and starts nothing until the owner confirms", async () => {
    const onScan = renderBar(3);
    expect(screen.getByRole("status").textContent).toContain(
      "3 files lack a visual fingerprint in this folder.",
    );

    fireEvent.click(screen.getByRole("button", { name: "Measure" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain("3 files in this folder");
    expect(onScan).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "Measure" }));
    await waitFor(() => expect(onScan).toHaveBeenCalledTimes(1));
  });

  it("says lacks for one file", () => {
    renderBar(1);
    expect(screen.getByRole("status").textContent).toContain(
      "1 file lacks a visual fingerprint in this folder.",
    );
  });

  it("does nothing when the confirmation is cancelled", async () => {
    const onScan = renderBar(1);
    fireEvent.click(screen.getByRole("button", { name: "Measure" }));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(onScan).not.toHaveBeenCalled();
  });

  it("shows progress, and a disabled button, while the job runs", () => {
    renderBar(0, vi.fn(), true);
    expect(screen.getByRole("status").textContent).toContain("Measuring a visual fingerprint");
    expect((screen.getByRole("button") as HTMLButtonElement).disabled).toBe(true);
  });
});
