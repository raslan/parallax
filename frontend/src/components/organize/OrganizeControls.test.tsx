// @vitest-environment jsdom
import type { ComponentProps } from "react";
import { describe, it, expect, vi, afterEach, beforeAll } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { OrganizeControls } from "@/components/organize/OrganizeControls";
import { organizeFields } from "@/lib/organizeSearch";
import { FILE_SORT_OPTIONS, FOLDER_SORT_OPTIONS } from "@/lib/organizeSort";
import { openViewOptions } from "@/test/viewOptions";

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Element.prototype.scrollIntoView = () => {};
});
afterEach(cleanup);

type Props = ComponentProps<typeof OrganizeControls>;

const base: Props = {
  viewMode: "grid",
  onViewMode: vi.fn(),
  size: 240,
  onSize: vi.fn(),
  cardKind: "mixed",
  registry: organizeFields,
  filters: {
    search: "",
    setSearch: vi.fn(),
    clauses: [],
    fieldsByKey: {},
    addClause: vi.fn(),
    removeClause: vi.fn(),
    updateClause: vi.fn(),
  },
};

const folderState = { sortKey: "files" as const, sortDir: "desc" as const, toggleSort: vi.fn() };
const fileState = { sortKey: "name" as const, sortDir: "asc" as const, toggleSort: vi.fn() };
const folderSort = { options: FOLDER_SORT_OPTIONS, state: folderState };
const fileSort = { options: FILE_SORT_OPTIONS, state: fileState };

describe("OrganizeControls", () => {
  it("keeps both sorts in the sheet, each with its own picker and arrow", async () => {
    render(<OrganizeControls {...base} folderSort={folderSort} fileSort={fileSort} />);
    const sheet = await openViewOptions();
    expect(within(sheet).getByRole("combobox", { name: "Sort folders" }).textContent).toBe("Files");
    fireEvent.keyDown(within(sheet).getByRole("combobox", { name: "Sort files" }), {
      key: "Enter",
    });
    fireEvent.click(screen.getByRole("option", { name: "Size" }));
    expect(fileState.toggleSort).toHaveBeenCalledWith("size");
    fireEvent.click(within(sheet).getByRole("button", { name: /^Descending/ }));
    expect(folderState.toggleSort).toHaveBeenCalledWith("files");
  });

  it("omits a sort when there is nothing to sort", async () => {
    render(<OrganizeControls {...base} />);
    expect(within(await openViewOptions()).queryByRole("combobox")).toBeNull();
  });

  it("offers the tag Columns menu in list view only, and only when given tag columns", () => {
    const tagColumns = { selected: ["title" as const], onChange: vi.fn() };
    const { rerender } = render(
      <OrganizeControls {...base} viewMode="list" tagColumns={tagColumns} />,
    );
    expect(screen.getByRole("button", { name: /Columns/ })).toBeTruthy();
    rerender(<OrganizeControls {...base} viewMode="grid" tagColumns={tagColumns} />);
    expect(screen.queryByRole("button", { name: /Columns/ })).toBeNull();
    rerender(<OrganizeControls {...base} viewMode="list" />);
    expect(screen.queryByRole("button", { name: /Columns/ })).toBeNull();
  });
});
