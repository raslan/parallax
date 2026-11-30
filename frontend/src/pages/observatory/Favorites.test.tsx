// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router";
import { CurrentRootProvider } from "@/components/observatory/CurrentRootProvider";
import { observatoryApi } from "@/lib/api";
import { fixtureObservatoryApi, mockObservatoryApi } from "@/test/mockObservatoryApi";
import { Folders } from "./Folders";

mockObservatoryApi();

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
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

const JAPAN = "Travel/Japan 2023";
const TORII = `${JAPAN}/torii gate.jpg`;
const TOAST = "Family/missing-birthday-toast.mp4";

// The fixtures live in memory for the whole file: put back what a test changed.
afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await fixtureObservatoryApi.setAlias(JAPAN, null, 1);
  await fixtureObservatoryApi.setCover(JAPAN, null, 1);
  await fixtureObservatoryApi.setFavorite(TORII, false, 1);
  await fixtureObservatoryApi.setFavorite("Family/Birthday party.mp4", true, 1);
  await fixtureObservatoryApi.setFavorite(TOAST, true, 1);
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

const AT_JAPAN = `/observatory/folders?path=${encodeURIComponent(JAPAN)}`;

async function openMenu(item: string) {
  const trigger = await screen.findByRole("button", { name: "Folder options" });
  fireEvent.keyDown(trigger, { key: "ArrowDown" });
  fireEvent.click(await screen.findByRole("menuitem", { name: item }));
}

async function showFavorites(layout: "By folder" | "All") {
  fireEvent.click(await screen.findByRole("radio", { name: "Favorites" }));
  const group = within(await screen.findByRole("radiogroup", { name: "Favorites layout" }));
  fireEvent.click(group.getByRole("radio", { name: layout }));
}

describe("Library favorites", () => {
  it("By folder shows a tile per folder with its favorite count, and starring updates it", async () => {
    renderAt("/observatory/folders");
    await screen.findByRole("heading", { name: "Library" });
    await showFavorites("By folder");
    const family = await screen.findByRole("button", { name: /^Family/ });
    expect(within(family).getByText("2 favorites")).toBeTruthy();

    await showFavorites("All");
    const star = await screen.findByRole("button", { name: "Favorite Birthday party.mp4" });
    fireEvent.click(star);
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Favorite Birthday party.mp4" })).toBeNull(),
    );

    await showFavorites("By folder");
    expect(
      within(await screen.findByRole("button", { name: /^Family/ })).getByText("1 favorite"),
    ).toBeTruthy();
  });

  it("the folder tile shows four thumbnails at most", async () => {
    renderAt("/observatory/folders");
    await screen.findByRole("heading", { name: "Library" });
    await showFavorites("By folder");
    const family = await screen.findByRole("button", { name: /^Family/ });
    expect(family.querySelectorAll("[data-ob-collage] > *").length).toBe(4);
  });

  it("All shows each favorite once, with the folder one focus away and reachable on touch", async () => {
    renderAt("/observatory/folders");
    await screen.findByRole("heading", { name: "Library" });
    await showFavorites("All");
    const ramen = await screen.findByRole("button", { name: "ramen.jpg" });
    const tile = ramen.parentElement as HTMLElement;
    const folder = within(tile).getByRole("button", { name: "Open folder Japan 2023" });
    expect(folder.className).toContain("touch:opacity-100");
    expect(folder.className).toContain("group-focus-within:opacity-100");
    folder.focus();
    expect(document.activeElement).toBe(folder);
    fireEvent.click(folder);
    expect(screen.getByTestId("loc").textContent).toContain("path=Travel%2FJapan+2023");
    expect(await screen.findByRole("heading", { name: "Japan 2023" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "torii gate.jpg" })).toBeTruthy();
  });

  it("a missing favorite stays in the list, dimmed, and can be un-starred", async () => {
    renderAt("/observatory/folders");
    await screen.findByRole("heading", { name: "Library" });
    await showFavorites("All");
    const gone = await screen.findByRole("button", { name: "missing-birthday-toast.mp4" });
    expect(gone.getAttribute("aria-disabled")).toBe("true");
    const star = screen.getByRole("button", { name: "Favorite missing-birthday-toast.mp4" });
    expect(star.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(star);
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "missing-birthday-toast.mp4" })).toBeNull(),
    );
  });
});

describe("Library stars", () => {
  it("starring a tile does not open the viewer", async () => {
    renderAt(AT_JAPAN);
    const star = await screen.findByRole("button", { name: "Favorite torii gate.jpg" });
    expect(star.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(star);
    await waitFor(() => expect(star.getAttribute("aria-pressed")).toBe("true"));
    expect(screen.getByTestId("loc").textContent).not.toContain("open=");
  });

  it("flips at once and flips back when the request fails", async () => {
    vi.spyOn(observatoryApi, "setFavorite").mockImplementation(
      () => new Promise((_, reject) => setTimeout(() => reject(new Error("nope")), 150)),
    );
    renderAt(AT_JAPAN);
    const star = await screen.findByRole("button", { name: "Favorite torii gate.jpg" });
    fireEvent.click(star);
    await waitFor(() => expect(star.getAttribute("aria-pressed")).toBe("true"));
    await waitFor(() => expect(star.getAttribute("aria-pressed")).toBe("false"));
  });

  it("the viewer has a star too", async () => {
    renderAt(`${AT_JAPAN}&open=${encodeURIComponent(TORII)}`);
    const dialog = await screen.findByRole("dialog");
    const star = within(dialog).getByRole("button", { name: "Favorite torii gate.jpg" });
    fireEvent.click(star);
    await waitFor(() => expect(star.getAttribute("aria-pressed")).toBe("true"));
  });
});

describe("folder alias and cover", () => {
  it("renames for display only, then 'Use folder name' restores the name", async () => {
    renderAt(AT_JAPAN);
    await screen.findByRole("heading", { name: "Japan 2023" });
    await openMenu("Rename");
    const dialog = await screen.findByRole("dialog", { name: "Rename folder" });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Display name" }), {
      target: { value: "  Spring in Kyoto " },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("heading", { name: "Spring in Kyoto" })).toBeTruthy();
    // The path in the URL and on every entry is the real one.
    expect(screen.getByTestId("loc").textContent).toContain("path=Travel%2FJapan+2023");
    const view = await observatoryApi.folder(JAPAN, {}, 1);
    expect(view.folder.relPath).toBe(JAPAN);
    expect(view.folder.name).toBe("Japan 2023");
    expect(view.entries.every((e) => e.relPath.startsWith(`${JAPAN}/`))).toBe(true);

    await openMenu("Rename");
    fireEvent.click(
      within(await screen.findByRole("dialog", { name: "Rename folder" })).getByRole("button", {
        name: "Use folder name",
      }),
    );
    expect(await screen.findByRole("heading", { name: "Japan 2023" })).toBeTruthy();
  });

  it("the alias shows on the favorites tile and in the All label", async () => {
    await observatoryApi.setAlias(JAPAN, "Trip of a lifetime", 1);
    renderAt("/observatory/folders");
    await screen.findByRole("heading", { name: "Library" });
    await showFavorites("By folder");
    expect(await screen.findByRole("button", { name: /^Trip of a lifetime/ })).toBeTruthy();
    await showFavorites("All");
    expect(
      await screen.findByRole("button", { name: "Open folder Trip of a lifetime" }),
    ).toBeTruthy();
  });

  it("Choose cover sets the hero's cover and Reset clears alias and cover", async () => {
    renderAt(AT_JAPAN);
    await screen.findByRole("heading", { name: "Japan 2023" });
    const hero = screen.getByRole("heading", { name: "Japan 2023" }).closest("section")!;
    expect(hero.getAttribute("data-cover")).toBe(`${JAPAN}/Tokyo Tower.jpg`);

    await openMenu("Choose cover");
    const dialog = await screen.findByRole("dialog", { name: "Choose cover" });
    fireEvent.click(within(dialog).getByRole("button", { name: "torii gate.jpg" }));
    await waitFor(() => expect(hero.getAttribute("data-cover")).toBe(TORII));
    expect((await observatoryApi.folder(JAPAN, {}, 1)).folder.cover).toBe(TORII);

    await observatoryApi.setAlias(JAPAN, "Trip", 1);
    await openMenu("Reset name and cover");
    await waitFor(() => expect(screen.getByRole("heading", { name: "Japan 2023" })).toBeTruthy());
    await waitFor(() => expect(hero.getAttribute("data-cover")).toBe(`${JAPAN}/Tokyo Tower.jpg`));
    expect((await observatoryApi.folder(JAPAN, {}, 1)).folder.alias).toBeNull();
  });

  it("the menu says the rename is display only", async () => {
    renderAt(AT_JAPAN);
    await screen.findByRole("heading", { name: "Japan 2023" });
    await openMenu("Rename");
    expect(await screen.findByText("Display name only. Files are not renamed.")).toBeTruthy();
  });
});
