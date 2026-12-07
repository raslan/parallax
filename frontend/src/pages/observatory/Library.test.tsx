// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { CurrentRootProvider } from "@/components/observatory/CurrentRootProvider";
import { observatoryApi } from "@/lib/api";
import type { ObsAllEntry } from "@/types/observatory";
import { mockObservatoryApi } from "@/test/mockObservatoryApi";
import {
  chooseInViewOptions,
  closeViewOptions,
  filterByName,
  openViewOptions,
  viewOptionsOffered,
} from "@/test/viewOptions";
import { Library } from "./Library";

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

function Loc() {
  const { pathname, search } = useLocation();
  return <output data-testid="loc">{pathname + search}</output>;
}

function renderAt(url: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <Loc />
        <CurrentRootProvider>
          <div style={{ overflowY: "auto" }}>
            <Routes>
              <Route path="/observatory" element={<Library />} />
              <Route path="/observatory/folders" element={<p>folders page</p>} />
            </Routes>
          </div>
        </CurrentRootProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** The library has been read: its grid is up. */
const loaded = () => screen.findAllByRole("button", { name: /^Open folder / });

describe("Library landing", () => {
  it("sends an old ?path= link to Folders, keeping every param", () => {
    renderAt("/observatory?root=2&path=Travel&open=x.jpg&focus=y.jpg");
    expect(screen.getByTestId("loc").textContent).toBe(
      "/observatory/folders?root=2&path=Travel&open=x.jpg&focus=y.jpg",
    );
  });

  it("paints tiles and each tile's folder label opens Folders", async () => {
    renderAt("/observatory?root=1");
    await loaded();
    await filterByName("torii");
    expect(await screen.findByRole("button", { name: "torii gate.jpg" })).toBeTruthy();
    const label = screen.getByRole("button", { name: "Open folder Japan 2023" });
    fireEvent.click(label);
    await waitFor(() =>
      expect(screen.getByTestId("loc").textContent).toBe(
        "/observatory/folders?root=1&path=Travel%2FJapan%202023",
      ),
    );
  });

  it("Favorites narrows the same grid to starred files, as one flat list", async () => {
    renderAt("/observatory?root=1");
    await loaded();
    fireEvent.click(screen.getByRole("radio", { name: "Favorites" }));
    // This page's favorites never group by folder, so no layout switch.
    expect((await viewOptionsOffered()).switches).toEqual(["Show", "Tile size"]);
    await filterByName("torii");
    expect(await screen.findByText("Nothing matches")).toBeTruthy();
    await filterByName("ramen");
    expect(await screen.findByRole("button", { name: "ramen.jpg" })).toBeTruthy();
  });

  it("has Feed, and offers its kinds, tile size, sort, name box and filters", async () => {
    renderAt("/observatory?root=1");
    await loaded();
    expect(screen.getByRole("button", { name: "Feed" })).toBeTruthy();
    expect(await viewOptionsOffered()).toEqual({
      switches: ["Show", "Tile size"],
      sort: true,
      name: true,
      filters: true,
    });
  });

  it("Feed opens the viewer as a feed on the first file, and its folder line leaves for that folder", async () => {
    renderAt("/observatory?root=1");
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Feed" }));
    const dialog = await screen.findByRole("dialog");
    expect(screen.getByTestId("loc").textContent).toContain("open=");
    expect(within(dialog).queryByRole("group", { name: "Filmstrip" })).toBeNull();
    const folder = dialog.querySelector<HTMLButtonElement>("button[data-ob-folder]")!;
    fireEvent.click(folder);
    await waitFor(() =>
      expect(screen.getByTestId("loc").textContent).toMatch(/^\/observatory\/folders\?root=1/),
    );
  });

  it("hides Feed when nothing is viewable", async () => {
    renderAt("/observatory?root=1");
    await loaded();
    await filterByName("zzzz-no-such-file");
    await screen.findByText("Nothing matches");
    expect(screen.queryByRole("button", { name: "Feed" })).toBeNull();
  });

  it("keeps View & Filter open while another kind loads", async () => {
    renderAt("/observatory?root=1");
    await loaded();
    vi.spyOn(observatoryApi, "allFiles").mockImplementation(
      () => new Promise<ObsAllEntry[]>(() => {}),
    );
    const sheet = await openViewOptions();
    fireEvent.click(within(sheet).getByRole("radio", { name: "Videos" }));
    await waitFor(() => expect(observatoryApi.allFiles).toHaveBeenCalled());
    expect(screen.getByRole("dialog", { name: "View & Filter" })).toBe(sheet);
    expect(within(sheet).getByRole("combobox", { name: "Sort" })).toBeTruthy();
    closeViewOptions();
    expect(screen.getByRole("status", { name: "Loading" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "View & Filter, 1 active" })).toBeTruthy();
  });

  it("opens the viewer without leaving the page", async () => {
    renderAt("/observatory?root=1");
    await loaded();
    await filterByName("torii");
    fireEvent.click(await screen.findByRole("button", { name: "torii gate.jpg" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    const loc = screen.getByTestId("loc").textContent;
    expect(loc).toContain("/observatory?root=1");
    expect(loc).toContain("open=Travel%2FJapan+2023%2Ftorii+gate.jpg");
  });

  it("shows the loading state while the library reads", async () => {
    vi.spyOn(observatoryApi, "allFiles").mockImplementation(
      () => new Promise<ObsAllEntry[]>(() => {}),
    );
    renderAt("/observatory?root=1");
    await waitFor(() => expect(observatoryApi.allFiles).toHaveBeenCalled());
    expect(screen.getByRole("status", { name: "Loading" })).toBeTruthy();
  });

  it("shows the read error with a retry, not the skeleton", async () => {
    vi.spyOn(observatoryApi, "allFiles").mockRejectedValue(new Error("library is unavailable"));
    renderAt("/observatory?root=1");
    expect(await screen.findByText(/library is unavailable/)).toBeTruthy();
    expect(screen.queryByRole("status", { name: "Loading" })).toBeNull();
  });

  it("says so when the library is empty, and when there are no favorites", async () => {
    vi.spyOn(observatoryApi, "allFiles").mockResolvedValue([]);
    renderAt("/observatory?root=1");
    expect(await screen.findByText("No photos or videos here")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Favorites" }));
    expect(await screen.findByText("No favorites here yet")).toBeTruthy();
  });

  it("still says no favorites for a kind with none starred", async () => {
    vi.spyOn(observatoryApi, "allFiles").mockResolvedValue([]);
    renderAt("/observatory?root=1");
    fireEvent.click(await screen.findByRole("radio", { name: "Favorites" }));
    await chooseInViewOptions("Show", "Videos");
    expect(await screen.findByText("No favorites here yet")).toBeTruthy();
    expect(screen.queryByText("Nothing matches")).toBeNull();
  });

  it("shows the choose-a-folder state when no library exists", async () => {
    vi.spyOn(observatoryApi, "roots").mockResolvedValue([]);
    renderAt("/observatory");
    expect(await screen.findByText("Choose your media folder")).toBeTruthy();
  });
});
