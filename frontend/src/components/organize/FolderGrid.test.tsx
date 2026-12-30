// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { useState } from "react";

const media = vi.hoisted(() => ({ desktop: true }));
vi.mock("@/hooks/useMediaQuery", () => ({
  useMediaQuery: (q: string) => (q.includes("min-width") ? media.desktop : false),
}));
vi.mock("@/components/VirtualizedGrid", () => ({
  VirtualizedGrid: ({
    items,
    renderItem,
  }: {
    items: { path: string }[];
    renderItem: (item: unknown, i: number) => React.ReactNode;
  }) => items.map((f, i) => <div key={f.path}>{renderItem(f, i)}</div>),
}));

import { FolderBrowser } from "./FolderBrowser";
import type { OrganizeFolder } from "@/types/organize";

const counts = (files: number) => ({
  files,
  images: 0,
  videos: files,
  audio: 0,
  other: 0,
  bytes: files,
});
const folder = (n: number): OrganizeFolder => ({
  path: "",
  name: "Library",
  parent: null,
  breadcrumbs: [{ name: "Library", path: "" }],
  direct: counts(3),
  total: counts(99),
  subfolders: Array.from({ length: n }, (_, i) => {
    const name = `Folder ${String(i + 1).padStart(2, "0")}`;
    return { name, path: name, direct: counts(1), total: counts(1) };
  }),
});

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  // Room for five 200px cards.
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1060);
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  cleanup();
  media.desktop = true;
  vi.restoreAllMocks();
});

function Page({
  n = 36,
  collapses = true,
  ...rest
}: { n?: number; collapses?: boolean } & Partial<Parameters<typeof FolderBrowser>[0]>) {
  const [showAll, onShowAll] = useState(false);
  return (
    <MemoryRouter>
      <FolderBrowser
        folder={folder(n)}
        viewMode="grid"
        cardSize={200}
        scrollElement={null}
        sortKey="name"
        sortDir="asc"
        onSort={() => {}}
        linkTo={(path) => `/x?path=${path}`}
        collapse={collapses ? { showAll, onShowAll } : undefined}
        {...rest}
      />
    </MemoryRouter>
  );
}
const shown = () => screen.getAllByRole("link", { name: /^Folder/ }).length;

describe("a long list of folder cards", () => {
  it("shows one row on desktop, and the rest in place", () => {
    render(<Page />);
    expect(shown()).toBe(5);
    expect(screen.getByText("Folders · 36")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show all 36" }));
    expect(shown()).toBe(36);
    fireEvent.click(screen.getByRole("button", { name: "Show fewer" }));
    expect(shown()).toBe(5);
  });

  it("shows two rows on a phone, and the rest in a sheet with a search", () => {
    media.desktop = false;
    render(<Page />);
    expect(shown()).toBe(10);
    fireEvent.click(screen.getByRole("button", { name: "Show all 36" }));
    const sheet = screen.getByRole("dialog", { name: "All 36 folders" });
    expect(within(sheet).getAllByRole("link")).toHaveLength(36);
    fireEvent.change(within(sheet).getByRole("textbox"), { target: { value: "07" } });
    expect(within(sheet).getByRole("link").getAttribute("href")).toBe("/x?path=Folder 07");
    fireEvent.change(within(sheet).getByRole("textbox"), { target: { value: "zzz" } });
    expect(within(sheet).getByText("No folder has that name.")).toBeTruthy();
  });

  it("a list folds to a few rows too", () => {
    render(<Page viewMode="list" />);
    expect(shown()).toBe(5);
    fireEvent.click(screen.getByRole("button", { name: "Show all 36" }));
    expect(shown()).toBe(36);
  });

  it("stays whole when it fits, is searched, or was not asked to fold", () => {
    for (const props of [
      { n: 5 },
      { search: "Folder" },
      { search: "Folder", viewMode: "list" as const },
      { collapses: false },
    ]) {
      render(<Page {...props} />);
      expect(screen.queryByRole("button", { name: /Show all/ })).toBeNull();
      expect(shown()).toBe(props.n ?? 36);
      cleanup();
    }
  });

  it("a card with a cover keeps its counts, rename and merge", () => {
    const onRename = vi.fn();
    render(
      <Page
        n={1}
        cover={(f) => <img alt="" data-testid={`cover-${f.path}`} />}
        onRename={onRename}
        onMerge={() => {}}
      />,
    );
    expect(screen.getByTestId("cover-Folder 01")).toBeTruthy();
    expect(screen.getByRole("link").textContent).toContain("1file");
    fireEvent.click(screen.getByRole("button", { name: "Rename Folder 01" }));
    expect(onRename).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Merge Folder 01 into…" })).toBeTruthy();
  });
});
