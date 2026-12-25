// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { BrowseControls } from "@/components/organize/BrowseControls";

afterEach(cleanup);

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

describe("BrowseControls", () => {
  it("shows the sort picker beside the view toggle, and the arrow re-sorts", () => {
    const onSort = vi.fn();
    render(
      <BrowseControls
        viewMode="grid"
        onViewMode={vi.fn()}
        size={240}
        onSize={vi.fn()}
        fileSort={{
          label: "Sort files",
          options: [{ value: "size", label: "Size" }],
          value: "size",
          dir: "desc",
          onSort,
        }}
      />,
    );
    expect(screen.getByRole("combobox", { name: "Sort files" }).textContent).toContain("Size");
    expect(screen.getByRole("button", { name: "List view" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Descending/ }));
    expect(onSort).toHaveBeenCalledWith("size");
  });
});
