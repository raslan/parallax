// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ObsRoot } from "@/types/observatory";
import { RemoveAllLibrariesDialog } from "./RemoveAllLibrariesDialog";
import { RemoveLibraryDialog } from "./RemoveLibraryDialog";

afterEach(cleanup);

const library: ObsRoot = {
  id: 2,
  path: "/media/podcasts",
  name: "Podcasts",
  position: 1,
  lastScanAt: null,
  lastScanStatus: null,
  scanActive: false,
  audioStart: null,
  fileCount: 4,
  favorites: 38,
  names: 12,
};

function show(counts = { favorites: 38, names: 12 }) {
  const fns = { onKeep: vi.fn(), onDelete: vi.fn(), onCancel: vi.fn() };
  render(<RemoveLibraryDialog library={library} counts={counts} {...fns} />);
  return fns;
}

describe("RemoveLibraryDialog", () => {
  it("names the library, shows both actions, Cancel and what is kept, and calls nothing yet", () => {
    const fns = show();
    expect(screen.getByText("Remove “Podcasts”?")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove, keep favorites and names" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove and delete them too" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
    expect(screen.getByText("Keeping: 38 favorites, 12 folder names")).toBeTruthy();
    expect(fns.onKeep).not.toHaveBeenCalled();
    expect(fns.onDelete).not.toHaveBeenCalled();
    expect(fns.onCancel).not.toHaveBeenCalled();
  });

  it("each button calls only its own handler", () => {
    const fns = show();
    fireEvent.click(screen.getByRole("button", { name: "Remove, keep favorites and names" }));
    expect(fns.onKeep).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Remove and delete them too" }));
    expect(fns.onDelete).toHaveBeenCalledTimes(1);
    expect(fns.onCancel).not.toHaveBeenCalled();
  });

  it("shows the spinner only on the button that was pressed", () => {
    const props = {
      library,
      counts: { favorites: 1, names: 1 },
      onKeep() {},
      onDelete() {},
      onCancel() {},
    };
    const { rerender } = render(<RemoveLibraryDialog {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove and delete them too" }));
    rerender(<RemoveLibraryDialog {...props} busy />);
    const spinning = (name: string) =>
      screen.getByRole("button", { name }).querySelector(".animate-spin") !== null;
    expect(spinning("Remove and delete them too")).toBe(true);
    expect(spinning("Remove, keep favorites and names")).toBe(false);
  });

  it("Escape cancels", () => {
    const fns = show();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(fns.onCancel).toHaveBeenCalledTimes(1);
    expect(fns.onKeep).not.toHaveBeenCalled();
    expect(fns.onDelete).not.toHaveBeenCalled();
  });
});

describe("RemoveAllLibrariesDialog", () => {
  it("asks about all of them with the same two actions", () => {
    const onKeep = vi.fn();
    render(
      <RemoveAllLibrariesDialog
        count={3}
        counts={{ favorites: 1, names: 1 }}
        onKeep={onKeep}
        onDelete={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByText("Remove all 3 libraries?")).toBeTruthy();
    expect(screen.getByText("Keeping: 1 favorite, 1 folder name")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove, keep favorites and names" }));
    expect(onKeep).toHaveBeenCalled();
  });
});
