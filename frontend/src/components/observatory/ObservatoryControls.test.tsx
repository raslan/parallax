// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useQueryBuilder } from "@/hooks/useQueryBuilder";
import { libraryFields } from "@/lib/observatoryFields";
import type { GridSize } from "@/lib/observatoryGrid";
import { closeViewOptions, openViewOptions } from "@/test/viewOptions";
import type {
  FavoritesLayout,
  LibraryBrowse,
  LibraryKind,
  ObsSort,
  ObsSortDir,
} from "@/types/observatory";
import { ObservatoryControls } from "./ObservatoryControls";

const media = vi.hoisted(() => ({ desktop: false }));
vi.mock("@/hooks/useMediaQuery", () => ({
  useMediaQuery: (q: string) => (q.includes("min-width") ? media.desktop : false),
}));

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

afterEach(() => {
  cleanup();
  media.desktop = false;
});

/** The controls over real state, as a page holds it. `bare` leaves out what Audio does not have. */
function Page({ bare = false, feed = true, showSort = true }) {
  const [browse, setBrowse] = useState<LibraryBrowse>("browse");
  const [layout, setLayout] = useState<FavoritesLayout>("folders");
  const [kind, setKind] = useState<LibraryKind>("all");
  const [gridSize, setGridSize] = useState<GridSize>("s");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<ObsSort>("added");
  const [dir, setDir] = useState<ObsSortDir>("desc");
  const builder = useQueryBuilder(libraryFields);
  return (
    <ObservatoryControls
      browse={browse}
      onBrowse={setBrowse}
      feed={feed}
      search={search}
      onSearch={setSearch}
      kind={bare ? undefined : kind}
      onKind={bare ? undefined : setKind}
      gridSize={bare ? undefined : gridSize}
      onGridSize={bare ? undefined : setGridSize}
      favoritesLayout={layout}
      onFavoritesLayout={setLayout}
      sort={sort}
      sortDir={dir}
      onSort={(next) => {
        setSort(next);
        setDir("desc");
      }}
      onSortDir={() => setDir((d) => (d === "asc" ? "desc" : "asc"))}
      showSort={showSort}
      registry={libraryFields}
      builder={builder}
    />
  );
}

const nameBox = () => screen.getByRole("textbox", { name: "Filter by file name" });
const groups = (sheet: HTMLElement) =>
  within(sheet)
    .getAllByRole("radiogroup")
    .map((g) => g.getAttribute("aria-label"));

describe("the control row", () => {
  it("holds Browse/Favorites with an icon each, Feed and View options, and nothing else", () => {
    render(<Page />);
    for (const name of ["Browse", "Favorites"]) {
      expect(screen.getByRole("radio", { name }).querySelector("svg")).toBeTruthy();
    }
    expect(screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual([
      "Feed",
      "View options",
    ]);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.getAllByRole("radiogroup")).toHaveLength(1);
  });

  it("has Feed only where the page says so, and pressing it does nothing", () => {
    const { unmount } = render(<Page />);
    fireEvent.click(screen.getByRole("button", { name: "Feed" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    unmount();
    render(<Page feed={false} />);
    expect(screen.queryByRole("button", { name: "Feed" })).toBeNull();
  });
});

describe("View options sheet", () => {
  it.each([false, true])("holds every control, in order (desktop: %s)", async (desktop) => {
    media.desktop = desktop;
    render(<Page />);
    const sheet = await openViewOptions();
    expect(groups(sheet)).toEqual(["Show", "Tile size"]);
    const inOrder = [
      nameBox(),
      within(sheet).getByRole("radiogroup", { name: "Show" }),
      within(sheet).getByRole("radiogroup", { name: "Tile size" }),
      within(sheet).getByRole("combobox", { name: "Sort" }),
      within(sheet).getByRole("button", { name: /^Descending/ }),
      within(sheet).getByRole("button", { name: "Add filter" }),
    ];
    for (let i = 1; i < inOrder.length; i++) {
      expect(
        inOrder[i - 1]!.compareDocumentPosition(inOrder[i]!) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  it("opens without focusing the name box, which would raise a phone's keyboard", async () => {
    render(<Page />);
    const sheet = await openViewOptions();
    expect(document.activeElement).toBe(sheet);
  });

  it("offers the favorites layout only while the favorites show, after the filters", async () => {
    render(<Page />);
    fireEvent.click(screen.getByRole("radio", { name: "Favorites" }));
    const sheet = await openViewOptions();
    expect(groups(sheet)).toEqual(["Show", "Tile size", "Favorites layout"]);
    expect(
      within(sheet)
        .getByRole("button", { name: "Add filter" })
        .compareDocumentPosition(
          within(sheet).getByRole("radiogroup", { name: "Favorites layout" }),
        ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("leaves out what the page does not have", async () => {
    render(<Page bare showSort={false} />);
    const sheet = await openViewOptions();
    expect(within(sheet).queryByRole("radiogroup")).toBeNull();
    expect(within(sheet).queryByRole("combobox", { name: "Sort" })).toBeNull();
    expect(within(sheet).queryByText("Sort")).toBeNull();
    expect(nameBox()).toBeTruthy();
    expect(within(sheet).getByRole("button", { name: "Add filter" })).toBeTruthy();
  });

  it("Escape in a filled name box clears it and keeps the sheet; the next one closes", async () => {
    render(<Page />);
    await openViewOptions();
    fireEvent.change(nameBox(), { target: { value: "rain" } });
    nameBox().focus();
    fireEvent.keyDown(nameBox(), { key: "Escape" });
    expect((nameBox() as HTMLInputElement).value).toBe("");
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.keyDown(nameBox(), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("gives focus back to the View options button when it closes", async () => {
    render(<Page />);
    await openViewOptions();
    closeViewOptions();
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "View options" })),
    );
  });
});

describe("naming a file on a phone", () => {
  const HINT = /Press Done on the keyboard/;
  const dim = () => document.querySelector(".fixed.inset-0[class*='bg-black']");
  const open = async () => {
    render(<Page />);
    return openViewOptions();
  };

  it("pins the sheet to the top with no dimming, leaving only the name box", async () => {
    const sheet = await open();
    expect(sheet.className).toContain("bottom-0");
    expect(dim()).toBeTruthy();
    expect(screen.queryByText(HINT)).toBeNull();

    fireEvent.focus(nameBox());
    expect(screen.getByRole("dialog", { name: "View options" })).toBe(sheet);
    expect(sheet.className).toContain("top-0");
    expect(sheet.className).not.toMatch(/(^| )bottom-0( |$)/);
    expect(dim()).toBeNull();
    expect(screen.getByText(HINT)).toBeTruthy();
    expect(within(sheet).queryByRole("radiogroup")).toBeNull();
    expect(within(sheet).queryByRole("combobox")).toBeNull();
    expect(within(sheet).queryByRole("button", { name: "Add filter" })).toBeNull();

    fireEvent.blur(nameBox());
    expect(sheet.className).not.toContain("top-0");
    expect(dim()).toBeTruthy();
    expect(within(sheet).getByRole("combobox", { name: "Sort" })).toBeTruthy();
  });

  it("dims again behind the sheet, not over it", async () => {
    const sheet = await open();
    fireEvent.focus(nameBox());
    fireEvent.blur(nameBox());
    // Both are portals into the body at one z-index: whichever comes later paints on top.
    expect(dim()!.compareDocumentPosition(sheet) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("stays pinned while focus moves to the box's clear button, and pressing it keeps focus", async () => {
    const sheet = await open();
    nameBox().focus();
    fireEvent.change(nameBox(), { target: { value: "rain" } });
    const clear = screen.getByRole("button", { name: "Clear" });
    // A cancelled mousedown leaves the focus, and so the keyboard and the sheet, where they are.
    expect(fireEvent.mouseDown(clear)).toBe(false);
    expect(fireEvent.mouseDown(screen.getByRole("button", { name: "Close" }))).toBe(false);
    expect(fireEvent.mouseDown(nameBox())).toBe(true);
    fireEvent.blur(nameBox(), { relatedTarget: clear });
    expect(sheet.className).toContain("top-0");
  });

  it("the keyboard's Done key leaves the box and brings the sheet back", async () => {
    const sheet = await open();
    expect(nameBox().getAttribute("enterkeyhint")).toBe("done");
    act(() => nameBox().focus());
    expect(sheet.className).toContain("top-0");
    fireEvent.keyDown(nameBox(), { key: "Enter" });
    expect(document.activeElement).not.toBe(nameBox());
    expect(sheet.className).not.toContain("top-0");
  });

  it("opens unpinned again after being closed while pinned", async () => {
    const pinned = await open();
    act(() => nameBox().focus());
    expect(pinned.className).toContain("top-0");
    closeViewOptions();
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const sheet = await openViewOptions();
    expect(sheet.className).toContain("bottom-0");
    expect(within(sheet).getByRole("combobox", { name: "Sort" })).toBeTruthy();
  });

  it("never moves the side sheet on desktop", async () => {
    media.desktop = true;
    const sheet = await open();
    const before = sheet.className;
    fireEvent.focus(nameBox());
    expect(sheet.className).toBe(before);
    expect(dim()).toBeTruthy();
    expect(screen.queryByText(HINT)).toBeNull();
    expect(within(sheet).getByRole("combobox", { name: "Sort" })).toBeTruthy();
  });
});

describe("what is active shows on the page", () => {
  const chips = () => screen.queryByRole("list", { name: "Active view options" });
  const button = () => screen.getByRole("button", { name: /^View options/ });
  // The badge is the button's one hidden span: its name is already in the accessible name.
  const badge = () => button().querySelector("span[aria-hidden]")?.textContent ?? null;

  it("has no badge and no chips to begin with, nor for the tile size and layout", async () => {
    render(<Page />);
    fireEvent.click(screen.getByRole("radio", { name: "Favorites" }));
    const sheet = await openViewOptions();
    fireEvent.click(within(sheet).getByRole("radio", { name: "XL" }));
    fireEvent.click(
      within(within(sheet).getByRole("radiogroup", { name: "Favorites layout" })).getByRole(
        "radio",
        { name: "All" },
      ),
    );
    closeViewOptions();
    expect(chips()).toBeNull();
    expect(button().getAttribute("aria-label")).toBe("View options");
    expect(badge()).toBeNull();
  });

  it("counts each on the badge and lists it as a chip that resets that one thing", async () => {
    render(<Page />);
    const sheet = await openViewOptions();
    fireEvent.change(nameBox(), { target: { value: "night" } });
    fireEvent.click(within(sheet).getByRole("radio", { name: "Photos" }));
    fireEvent.click(within(sheet).getByRole("button", { name: /^Descending/ }));
    fireEvent.click(within(sheet).getByRole("button", { name: "Add filter" }));
    fireEvent.click(await screen.findByText("File size"));
    closeViewOptions();

    expect(badge()).toBe("4");
    expect(button().getAttribute("aria-label")).toBe("View options, 4 active");
    const names = () =>
      within(chips()!)
        .getAllByRole("button")
        .map((b) => b.getAttribute("aria-label"));
    expect(names()).toEqual([
      "Remove Name: night",
      "Remove Show: Photos",
      "Remove Sort: Added to library, ascending",
      "Remove File size > 50",
    ]);

    fireEvent.click(screen.getByRole("button", { name: "Remove Show: Photos" }));
    expect(badge()).toBe("3");
    fireEvent.click(screen.getByRole("button", { name: /^Remove Sort/ }));
    fireEvent.click(screen.getByRole("button", { name: "Remove File size > 50" }));
    expect(names()).toEqual(["Remove Name: night"]);
    fireEvent.click(screen.getByRole("button", { name: "Remove Name: night" }));
    expect(chips()).toBeNull();
    await openViewOptions();
    expect((nameBox() as HTMLInputElement).value).toBe("");
  });

  it("Clear filters removes the conditions and leaves the name box alone", async () => {
    render(<Page />);
    const sheet = await openViewOptions();
    fireEvent.change(nameBox(), { target: { value: "night" } });
    fireEvent.click(within(sheet).getByRole("button", { name: "Add filter" }));
    fireEvent.click(await screen.findByText("File size"));
    fireEvent.click(within(sheet).getByRole("button", { name: "Clear filters" }));
    closeViewOptions();
    expect(badge()).toBe("1");
  });
});
