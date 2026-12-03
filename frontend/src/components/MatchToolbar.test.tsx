// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MatchToolbar } from "./MatchToolbar";

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

afterEach(cleanup);

const base = {
  count: 2,
  allSelected: false,
  onToggleAll: vi.fn(),
  sortBy: "name",
  onSortByChange: vi.fn(),
  sortOptions: [{ value: "name", label: "Name" }],
  sortDir: "asc" as const,
  onToggleSortDir: vi.fn(),
};

describe("MatchToolbar", () => {
  it("counts the matches and wires Select all and the sort direction", () => {
    const { container } = render(<MatchToolbar {...base} />);
    expect(container.querySelector("p")?.textContent).toBe("2 files match");
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all" }));
    fireEvent.click(screen.getByRole("button", { name: /Ascending/ }));
    expect(base.onToggleAll).toHaveBeenCalledOnce();
    expect(base.onToggleSortDir).toHaveBeenCalledOnce();
  });

  // Count and Select all make one line; the sort and view controls make the next.
  it("keeps the sort and view controls together, apart from Select all", () => {
    render(
      <MatchToolbar {...base} count={1}>
        <button type="button">view</button>
      </MatchToolbar>,
    );
    const sort = screen.getByRole("combobox");
    const group = sort.parentElement;
    expect(group?.textContent).toContain("view");
    expect(group?.textContent).not.toContain("Select all");
    expect(screen.getByText("Select all").parentElement).toBe(group?.parentElement);
  });
});
