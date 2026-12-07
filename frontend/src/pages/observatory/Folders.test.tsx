// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router";
import { CurrentRootProvider } from "@/components/observatory/CurrentRootProvider";
import { observatoryApi } from "@/lib/api";
import { fixtureObservatoryApi, mockObservatoryApi } from "@/test/mockObservatoryApi";
import {
  chooseInViewOptions,
  closeViewOptions,
  filterByName,
  openViewOptions,
  viewOptionsOffered,
} from "@/test/viewOptions";
import { Folders } from "./Folders";

mockObservatoryApi();

beforeEach(() => localStorage.clear());

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  // jsdom has no layout: give every element a 1000 x 600 box.
  for (const prop of ["clientWidth", "offsetWidth"]) {
    Object.defineProperty(HTMLElement.prototype, prop, { configurable: true, value: 1000 });
  }
  for (const prop of ["clientHeight", "offsetHeight"]) {
    Object.defineProperty(HTMLElement.prototype, prop, { configurable: true, value: 600 });
  }
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 1000,
      bottom: 600,
      width: 1000,
      height: 600,
    }) as DOMRect;
  Element.prototype.scrollIntoView = () => {};
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function LocationProbe() {
  const { search } = useLocation();
  return <output data-testid="loc">{search}</output>;
}

function renderAt(url: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <LocationProbe />
        <CurrentRootProvider>
          <div style={{ overflowY: "auto" }}>
            <Folders />
          </div>
        </CurrentRootProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const JAPAN = "/observatory/folders?path=Travel%2FJapan%202023";

describe("Folders page", () => {
  it("shows the open folder's name, crumbs and rows from ?path=", async () => {
    renderAt(JAPAN);
    expect(await screen.findByRole("heading", { name: "Japan 2023" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Travel" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Kyoto rain.mp4" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "torii gate.jpg" })).toBeTruthy();
  });

  it("opening another folder scrolls the page back to the top", async () => {
    renderAt("/observatory/folders?path=Travel");
    const card = await screen.findByRole("button", { name: /Iceland/ });
    const scroller = card.closest<HTMLElement>('[style*="overflow-y"]');
    if (!scroller) throw new Error("no scroller");
    let top = 500;
    // jsdom has no Element.scrollTo: a stand-in that records where the page was sent.
    scroller.scrollTo = ((o: ScrollToOptions) => {
      top = o.top ?? 0;
    }) as typeof scroller.scrollTo;
    fireEvent.click(card);
    expect(await screen.findByRole("heading", { name: "Iceland" })).toBeTruthy();
    expect(top).toBe(0);
  });

  it.each([
    [false, "false"],
    [true, "true"],
  ])("the cover picker marks the cover only when picked=%s", async (coverPicked, pressed) => {
    const real = fixtureObservatoryApi.folder;
    const torii = "Travel/Japan 2023/torii gate.jpg";
    vi.spyOn(observatoryApi, "folder").mockImplementation(async (...args) => {
      const view = await real(...args);
      return view.folder.relPath === "Travel/Japan 2023"
        ? { ...view, folder: { ...view.folder, cover: torii, coverPicked } }
        : view;
    });
    renderAt(JAPAN);
    const trigger = await screen.findByRole("button", { name: "Folder options" });
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Choose cover" }));
    const dialog = await screen.findByRole("dialog", { name: "Choose cover" });
    const tile = within(dialog).getByRole("button", { name: "torii gate.jpg" });
    expect(tile.getAttribute("aria-pressed")).toBe(pressed);
  });

  it("shows subfolder cards that open the folder", async () => {
    renderAt("/observatory/folders?path=Travel");
    fireEvent.click(await screen.findByRole("button", { name: /Iceland/ }));
    expect(await screen.findByRole("heading", { name: "Iceland" })).toBeTruthy();
  });

  it("lays subfolders out in a wrapping grid, never a horizontal scroller", async () => {
    renderAt("/observatory/folders?path=Travel");
    const card = await screen.findByRole("button", { name: /Iceland/ });
    // The card's cell, then the virtualised row that lays the cells out.
    const row = card.parentElement!.parentElement!;
    expect(row.style.display).toBe("grid");
    // Three small cards (the default size) fit the 1000px page, and a column may shrink below its
    // content, so a card never makes a phone scroll sideways.
    expect(row.style.gridTemplateColumns).toBe("repeat(3, minmax(0, 1fr))");
  });

  it("does not call a folder that holds only subfolders empty", async () => {
    renderAt("/observatory/folders");
    await screen.findByRole("button", { name: /Travel/ });
    expect(screen.queryByText("No photos or videos here")).toBeNull();
  });

  it("says a folder is empty when it holds no files and no subfolders", async () => {
    renderAt("/observatory/folders?path=Travel%2FEmpty%20trip");
    expect(await screen.findByText("No photos or videos here")).toBeTruthy();
  });

  it("keeps a dark scrim behind the folder hero's text", async () => {
    renderAt("/observatory/folders?path=Travel");
    const heading = await screen.findByRole("heading", { name: "Travel" });
    const hero = heading.closest("section")!;
    const scrim = [...hero.querySelectorAll<HTMLElement>("[style]")].find((el) =>
      el.style.backgroundImage.includes("--ob-scrim"),
    );
    expect(scrim).toBeTruthy();
  });

  it("the kind switch filters rows", async () => {
    renderAt(JAPAN);
    await screen.findByRole("button", { name: "torii gate.jpg" });
    await chooseInViewOptions("Show", "Videos");
    expect(screen.queryByRole("button", { name: "torii gate.jpg" })).toBeNull();
    expect(screen.getByRole("button", { name: "Kyoto rain.mp4" })).toBeTruthy();
    await chooseInViewOptions("Show", "Photos");
    expect(screen.getByRole("button", { name: "torii gate.jpg" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Kyoto rain.mp4" })).toBeNull();
  });

  it("the kind switch also leaves out folders with none of that kind inside", async () => {
    renderAt("/observatory/folders");
    await screen.findByRole("button", { name: /Travel/ });
    expect(screen.getByRole("button", { name: /^Sounds/ })).toBeTruthy(); // only recordings inside
    await chooseInViewOptions("Show", "Videos");
    expect(screen.queryByRole("button", { name: /^Sounds/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Travel/ })).toBeTruthy(); // videos two levels down
    await chooseInViewOptions("Show", "All");
    expect(screen.getByRole("button", { name: /^Sounds/ })).toBeTruthy();
  });

  it("a filename filter narrows the rows", async () => {
    renderAt(JAPAN);
    await screen.findByRole("button", { name: "torii gate.jpg" });
    await openViewOptions();
    fireEvent.click(await screen.findByRole("button", { name: "Add filter" }));
    fireEvent.click(await screen.findByText("Name"));
    fireEvent.change(await screen.findByPlaceholderText("Type to match…"), {
      target: { value: "kyoto" },
    });
    closeViewOptions();
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "torii gate.jpg" })).toBeNull(),
    );
    expect(screen.getByRole("button", { name: "Kyoto rain.mp4" })).toBeTruthy();
  });

  it("the quick name box narrows the rows as you type, and clears", async () => {
    renderAt(JAPAN);
    await screen.findByRole("button", { name: "torii gate.jpg" });
    await filterByName("KYOTO");
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "torii gate.jpg" })).toBeNull(),
    );
    expect(screen.getByRole("button", { name: "Kyoto rain.mp4" })).toBeTruthy();
    await filterByName("no such file");
    expect(await screen.findByText("Nothing matches")).toBeTruthy();
    await filterByName("");
    expect(await screen.findByRole("button", { name: "torii gate.jpg" })).toBeTruthy();
  });

  it("the quick name box narrows the folder cards too, and says so when none match", async () => {
    renderAt("/observatory/folders?path=Travel");
    await screen.findByRole("button", { name: /Japan 2023/ });
    expect(screen.getByRole("button", { name: /Iceland/ })).toBeTruthy();
    await filterByName("ICELAND");
    await waitFor(() => expect(screen.queryByRole("button", { name: /Japan 2023/ })).toBeNull());
    expect(screen.getByRole("button", { name: /^Iceland/ })).toBeTruthy();
    await filterByName("no such folder");
    expect(await screen.findByText("Nothing matches")).toBeTruthy();
  });

  it("the quick name box is forgotten when another folder opens", async () => {
    renderAt("/observatory/folders?path=Travel");
    await screen.findByRole("button", { name: /Japan 2023/ });
    await filterByName("japan");
    fireEvent.click(screen.getByRole("button", { name: /^Japan 2023/ }));
    await screen.findByRole("heading", { name: "Japan 2023" });
    expect(screen.getByRole("button", { name: "View & Filter" })).toBeTruthy();
    expect(await screen.findByRole("button", { name: "torii gate.jpg" })).toBeTruthy();
    await openViewOptions();
    expect(
      (screen.getByRole("textbox", { name: "Filter by file name" }) as HTMLInputElement).value,
    ).toBe("");
  });

  it("sorts by duration, longest first, and the direction toggle reverses it", async () => {
    renderAt(JAPAN);
    await screen.findByRole("button", { name: "torii gate.jpg" });
    const order = () =>
      [...document.querySelectorAll("[data-ob-entry]")].map((n) =>
        n.getAttribute("data-ob-entry")!.split("/").pop(),
      );
    await openViewOptions();
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Sort" }), { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("option", { name: "Sort: Duration" }));
    // Videos have a length and photos do not: the longest video leads and photos come last.
    await waitFor(() => expect(order().at(-1)).toMatch(/\.jpg$/));
    const longestFirst = order();
    expect(longestFirst[0]).toMatch(/\.(mp4|mov)$/);
    fireEvent.click(screen.getByRole("button", { name: "Descending: Z to A, largest first" }));
    await waitFor(() => expect(order()).not.toEqual(longestFirst));
    // Whichever way it runs, photos with no length stay at the end.
    expect(order().at(-1)).toMatch(/\.jpg$/);
  });

  it("hides the sort control on a page with only folders", async () => {
    renderAt("/observatory/folders?path=Travel");
    await screen.findByRole("button", { name: /Japan 2023/ });
    await openViewOptions();
    expect(screen.queryByRole("combobox", { name: "Sort" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^(Ascending|Descending)/ })).toBeNull();
  });

  it("has Feed, and offers its kinds, tile size, sort, name box and filters", async () => {
    renderAt(JAPAN);
    await screen.findByRole("heading", { name: "Japan 2023" });
    expect(screen.getByRole("button", { name: "Feed" })).toBeTruthy();
    expect(await viewOptionsOffered()).toEqual({
      switches: ["Show", "Tile size"],
      sort: true,
      name: true,
      filters: true,
    });
    fireEvent.click(screen.getByRole("radio", { name: "Favorites" }));
    expect(screen.getByRole("button", { name: "Feed" })).toBeTruthy();
    expect((await viewOptionsOffered()).switches).toEqual([
      "Show",
      "Tile size",
      "Favorites layout",
    ]);
  });

  it("links to the Audio page only when the folder has audio", async () => {
    const { unmount } = renderAt("/observatory/folders?path=Audio%2FField%20recordings");
    const link = await screen.findByRole("link", { name: "3 recordings in Audio" });
    expect(link.getAttribute("href")).toBe(
      "/observatory/audio?root=1&path=Audio%2FField%20recordings",
    );
    unmount();
    renderAt(JAPAN);
    await screen.findByRole("heading", { name: "Japan 2023" });
    expect(screen.queryByRole("link", { name: /in Audio/ })).toBeNull();
  });

  it("renders a missing entry dimmed and not openable", async () => {
    renderAt("/observatory/folders?path=Family");
    const tile = await screen.findByRole("button", { name: "missing-birthday-toast.mp4" });
    expect(tile.getAttribute("aria-disabled")).toBe("true");
    expect(tile.parentElement?.className).toContain("opacity-40");
    const ok = screen.getByRole("button", { name: "Birthday party.mp4" });
    expect(ok.getAttribute("aria-disabled")).toBeNull();
  });

  it("highlights the ?focus= entry, then drops the param so history does not replay it", async () => {
    renderAt(`${JAPAN}&focus=Travel%2FJapan%202023%2Ftorii%20gate.jpg`);
    const tile = await screen.findByRole("button", { name: "torii gate.jpg" });
    await waitFor(() => expect(tile.getAttribute("data-highlighted")).toBe("true"));
    expect(
      screen.getByRole("button", { name: "Kyoto rain.mp4" }).getAttribute("data-highlighted"),
    ).toBeNull();
    await waitFor(() => expect(screen.getByTestId("loc").textContent).not.toContain("focus="), {
      timeout: 4000,
    });
    expect(screen.getByTestId("loc").textContent).toContain("path=Travel%2FJapan+2023");
    expect(tile.getAttribute("data-highlighted")).toBeNull();
  });

  it("drops a ?focus= that is not in the folder without an error", async () => {
    renderAt(`${JAPAN}&focus=Travel%2Fnope.jpg`);
    await screen.findByRole("heading", { name: "Japan 2023" });
    await waitFor(() => expect(screen.getByTestId("loc").textContent).not.toContain("focus="));
    expect(screen.getByRole("button", { name: "torii gate.jpg" })).toBeTruthy();
  });

  it("opening an entry puts it in ?open=", async () => {
    renderAt(JAPAN);
    fireEvent.click(await screen.findByRole("button", { name: "Kyoto rain.mp4" }));
    await waitFor(() =>
      expect(screen.getByTestId("loc").textContent).toContain(
        "open=Travel%2FJapan+2023%2FKyoto+rain.mp4",
      ),
    );
    expect(screen.getByTestId("loc").textContent).toContain("path=Travel%2FJapan+2023");
  });

  it("Feed opens at the folder's first file; its folder line closes it", async () => {
    renderAt(`${JAPAN}&root=1`);
    await screen.findByRole("heading", { name: "Japan 2023" });
    fireEvent.click(screen.getByRole("button", { name: "Feed" }));
    const dialog = await screen.findByRole("dialog");
    expect(screen.getByTestId("loc").textContent).toContain("open=");
    fireEvent.click(dialog.querySelector<HTMLButtonElement>("button[data-ob-folder]")!);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("un-starring the open file in Favorites closes Feed instead of showing a stale file", async () => {
    renderAt("/observatory/folders?root=1");
    await screen.findByRole("heading", { name: "Library" });
    fireEvent.click(screen.getByRole("radio", { name: "Favorites" }));
    await chooseInViewOptions("Favorites layout", "All");
    fireEvent.click(await screen.findByRole("button", { name: "Feed" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /^Favorite / }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("has no Feed in a folder with nothing to view", async () => {
    renderAt("/observatory/folders?path=Travel%2FEmpty%20trip");
    await screen.findByText("No photos or videos here");
    expect(screen.queryByRole("button", { name: "Feed" })).toBeNull();
  });

  it("Favorites groups by folder and an All switch flattens", async () => {
    renderAt("/observatory/folders");
    await screen.findByRole("heading", { name: "Library" });
    fireEvent.click(screen.getByRole("radio", { name: "Favorites" }));
    expect(await screen.findByRole("button", { name: /^Family/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Japan 2023/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "ramen.jpg" })).toBeNull();
    await chooseInViewOptions("Favorites layout", "All");
    expect(screen.queryByRole("button", { name: /^Family/ })).toBeNull();
    expect(screen.getByRole("button", { name: "ramen.jpg" })).toBeTruthy();
  });

  it("a favorites folder tile shows only that folder's favorites, with a way back and out", async () => {
    renderAt("/observatory/folders");
    await screen.findByRole("heading", { name: "Library" });
    fireEvent.click(screen.getByRole("radio", { name: "Favorites" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Japan 2023/ }));
    expect(await screen.findByRole("button", { name: "ramen.jpg" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Family/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Open folder" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "All favorite folders" }));
    expect(await screen.findByRole("button", { name: /^Family/ })).toBeTruthy();
  });

  it("shows a loading state while pending, and the error (not the skeleton) after a failure", async () => {
    vi.spyOn(observatoryApi, "folder").mockRejectedValue(new Error("root is unavailable"));
    renderAt(JAPAN);
    expect(screen.getByRole("status", { name: "Loading" })).toBeTruthy();
    expect(await screen.findByText(/root is unavailable/)).toBeTruthy();
    expect(screen.queryByRole("status", { name: "Loading" })).toBeNull();
  });

  describe("while a folder request is in flight", () => {
    const slow = () => {
      const real = fixtureObservatoryApi.folder;
      vi.spyOn(observatoryApi, "folder").mockImplementation(
        (...args) => new Promise((r) => setTimeout(() => r(real(...args)), 40)),
      );
    };

    it("keeps the folder on screen when only the sort changes", async () => {
      Element.prototype.hasPointerCapture = () => false;
      renderAt(JAPAN);
      await screen.findByRole("button", { name: "torii gate.jpg" });
      slow();
      await openViewOptions();
      const trigger = screen.getByRole("combobox", { name: "Sort" });
      fireEvent.keyDown(trigger, { key: "ArrowDown" });
      fireEvent.keyDown(await screen.findByRole("option", { name: "Sort: Size" }), {
        key: "Enter",
      });
      await waitFor(() => expect(observatoryApi.folder).toHaveBeenCalled());
      closeViewOptions();
      expect(screen.queryByRole("status", { name: "Loading" })).toBeNull();
      expect(screen.getByRole("heading", { name: "Japan 2023" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "torii gate.jpg" })).toBeTruthy();
    });

    it("shows the loading state when another folder opens", async () => {
      renderAt("/observatory/folders?path=Travel");
      const card = await screen.findByRole("button", { name: /Iceland/ });
      slow();
      fireEvent.click(card);
      expect(await screen.findByRole("status", { name: "Loading" })).toBeTruthy();
      expect(await screen.findByRole("heading", { name: "Iceland" })).toBeTruthy();
    });
  });

  it("moves the kind switch with the arrow keys, one tab stop", async () => {
    renderAt(JAPAN);
    await screen.findByRole("heading", { name: "Japan 2023" });
    await openViewOptions();
    const all = screen.getByRole("radio", { name: "All" });
    expect(all.getAttribute("tabindex")).toBe("0");
    expect(screen.getByRole("radio", { name: "Photos" }).getAttribute("tabindex")).toBe("-1");
    fireEvent.keyDown(all, { key: "ArrowRight" });
    expect(screen.getByRole("radio", { name: "Photos" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(screen.getByRole("radio", { name: "Photos" }), { key: "End" });
    expect(screen.getByRole("radio", { name: "Videos" }).getAttribute("aria-checked")).toBe("true");
  });

  it("explains an empty root", async () => {
    vi.spyOn(observatoryApi, "roots").mockResolvedValue([]);
    renderAt("/observatory/folders");
    expect(await screen.findByText("Choose your media folder")).toBeTruthy();
  });

  it("shows the library named in the URL, not the first, and every request names it", async () => {
    const folder = vi.spyOn(observatoryApi, "folder");
    const favorites = vi.spyOn(observatoryApi, "favorites");
    renderAt("/observatory/folders?root=2&path=Recipes");
    expect(await screen.findByRole("heading", { name: "Kitchen" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "pasta.jpg" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "torii gate.jpg" })).toBeNull();
    expect(document.querySelector('img[src*="root=2"]')).toBeTruthy();
    expect(document.querySelector('img[src*="root=1"]')).toBeNull();
    for (const [, , rootId] of folder.mock.calls) expect(rootId).toBe(2);
    for (const [rootId] of favorites.mock.calls) expect(rootId).toBe(2);
  });

  it("keeps the library in the URL when a folder opens", async () => {
    renderAt("/observatory/folders?root=2");
    fireEvent.click(await screen.findByRole("button", { name: /Kitchen/ }));
    expect(await screen.findByRole("heading", { name: "Kitchen" })).toBeTruthy();
    expect(screen.getByTestId("loc").textContent).toBe("?root=2&path=Recipes");
  });
});
