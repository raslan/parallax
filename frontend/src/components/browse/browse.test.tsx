// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach } from "vitest";
import { MemoryRouter } from "react-router";
import { LibraryBrowse } from "@/components/browse/LibraryBrowse";
import { LibraryCards } from "@/components/browse/LibraryCards";
import { ScopePill } from "@/components/browse/ScopePill";
import { folderView, type Scope } from "@/lib/libraryScope";
import type { CatalogueRow } from "@/types/catalogue";

vi.mock("@/components/VirtualizedGrid", () => ({
  VirtualizedGrid: <T,>({
    items,
    renderItem,
  }: {
    items: T[];
    renderItem: (i: T) => React.ReactNode;
  }) => (
    <div>
      {items.map((i, n) => (
        <div key={n}>{renderItem(i)}</div>
      ))}
    </div>
  ),
}));

afterEach(cleanup);

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const row = (rel_path: string): CatalogueRow => ({
  id: 1,
  kind: "video",
  library_id: 1,
  rel_path,
  name: rel_path,
  size: 10,
  has_thumbnail: false,
  has: [],
  missing: [],
});
const ROWS = [row("top.mp4"), row("a/one.mp4"), row("a/b/two.mp4")];

function shell(scope: Scope, folder = "a", hasLibraryList = true) {
  return render(
    <MemoryRouter>
      <LibraryBrowse
        libraryName="Movies"
        hasLibraryList={hasLibraryList}
        folder={folder}
        scope={scope}
        onScope={() => {}}
        view={folderView(ROWS, folder, scope)}
        linkTo={(p) => (p === null ? "/files" : `/files?path=${p}`)}
        viewMode="grid"
        cardSize={200}
        scrollElement={null}
        sortKey="name"
        sortDir="asc"
        onSort={() => {}}
      >
        <p>file section</p>
      </LibraryBrowse>
    </MemoryRouter>,
  );
}

describe("ScopePill", () => {
  it("changes scope on click and with the arrow keys", () => {
    const onChange = vi.fn();
    render(<ScopePill value="folder" onChange={onChange} />);
    // Each step to the right shows less.
    expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual([
      "All",
      "Recurse",
      "Folder",
    ]);
    fireEvent.click(screen.getByRole("radio", { name: "All" }));
    expect(onChange).toHaveBeenLastCalledWith("all");
    fireEvent.keyDown(screen.getByRole("radio", { name: "Folder" }), { key: "ArrowLeft" });
    expect(onChange).toHaveBeenLastCalledWith("recurse");
    expect(screen.getByRole("radio", { name: "Folder" }).getAttribute("aria-checked")).toBe("true");
  });
});

describe("LibraryBrowse", () => {
  it("starts the breadcrumb at the library list, which links to no library", () => {
    shell("folder");
    const nav = screen.getByRole("navigation", { name: "Folder path" });
    expect(nav.querySelector('a[href="/files"]')?.textContent).toBe("Libraries");
    expect(nav.querySelector('a[href="/files?path="]')?.textContent).toBe("Movies");
    expect(screen.getByText("file section")).toBeTruthy();
  });

  it("leaves out the Libraries crumb when there is one library", () => {
    shell("folder", "a", false);
    expect(screen.queryByText("Libraries")).toBeNull();
  });

  it("shows a card per subfolder, and none under All", () => {
    shell("folder");
    expect(screen.getByRole("link", { name: /^b/ })).toBeTruthy();
    cleanup();
    shell("all");
    expect(screen.queryByRole("link", { name: /^b/ })).toBeNull();
    expect(screen.queryByText(/Folders ·/)).toBeNull();
  });
});

describe("LibraryCards", () => {
  it("links each library by id", () => {
    render(
      <MemoryRouter>
        <LibraryCards
          libraries={[{ id: 7, name: "Movies", path: "/media/movies", files: 3 }]}
          linkTo={(id) => `/files?lib=${id}`}
        />
      </MemoryRouter>,
    );
    const link = screen.getByRole("link", { name: /Movies/ });
    expect(link.getAttribute("href")).toBe("/files?lib=7");
    expect(screen.getByText("files").parentElement?.textContent).toBe("3files");
  });
});
