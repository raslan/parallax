// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import type { ObsRoot } from "@/types/observatory";
import { LibrarySheet } from "./LibrarySheet";
import { LibrarySwitcher } from "./LibrarySwitcher";

afterEach(cleanup);

const root = (id: number, name: string, path: string): ObsRoot => ({
  id,
  path,
  name,
  position: id - 1,
  lastScanAt: null,
  lastScanStatus: null,
  scanActive: false,
  audioStart: null,
  fileCount: 0,
  favorites: 0,
  names: 0,
});
const FAMILY = root(1, "Family photos", "/media/family");
const PODCASTS = root(2, "Podcasts", "/media/podcasts");

function props(roots: ObsRoot[], currentId: number | null = 1) {
  return { roots, currentId, onSelect: vi.fn(), manageHref: "/observatory/settings" };
}

const open = (name = "Switch library") =>
  fireEvent.keyDown(screen.getByRole("button", { name }), { key: "ArrowDown" });

describe("LibrarySwitcher", () => {
  it("is hidden with one library", () => {
    const { container } = render(<LibrarySwitcher {...props([FAMILY])} />);
    expect(container.innerHTML).toBe("");
  });

  it("names the current library on the pill", () => {
    render(
      <MemoryRouter>
        <LibrarySwitcher {...props([FAMILY, PODCASTS], 2)} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("button", { name: "Switch library" }).textContent).toBe("Podcasts");
  });

  it("lists every library with its folder, the current one marked", async () => {
    render(
      <MemoryRouter>
        <LibrarySwitcher {...props([FAMILY, PODCASTS])} />
      </MemoryRouter>,
    );
    open();
    const items = await screen.findAllByRole("menuitem");
    expect(items.map((i) => i.textContent)).toEqual([
      "Family photos/media/family",
      "Podcasts/media/podcasts",
      "Manage libraries…",
    ]);
    expect(items[0]!.getAttribute("aria-current")).toBe("true");
    expect(items[1]!.getAttribute("aria-current")).toBeNull();
  });

  it("choosing a library selects it", async () => {
    const p = props([FAMILY, PODCASTS]);
    render(
      <MemoryRouter>
        <LibrarySwitcher {...p} />
      </MemoryRouter>,
    );
    open();
    fireEvent.click(await screen.findByRole("menuitem", { name: /Podcasts/ }));
    expect(p.onSelect).toHaveBeenCalledWith(2);
  });

  it("Manage libraries links to the settings page", async () => {
    render(
      <MemoryRouter>
        <LibrarySwitcher {...props([FAMILY, PODCASTS])} />
      </MemoryRouter>,
    );
    open();
    const link = await screen.findByRole("menuitem", { name: "Manage libraries…" });
    expect(link.getAttribute("href")).toBe("/observatory/settings");
  });
});

describe("LibrarySheet", () => {
  it("is hidden with one library", () => {
    const { container } = render(<LibrarySheet {...props([FAMILY])} />);
    expect(container.innerHTML).toBe("");
  });

  it("the chip opens a sheet with the same list, and choosing closes it", async () => {
    const p = props([FAMILY, PODCASTS]);
    render(
      <MemoryRouter>
        <LibrarySheet {...p} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Switch library" }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("Libraries")).toBeTruthy();
    expect(
      within(sheet)
        .getByRole("button", { name: /Family photos/ })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(within(sheet).getByText("/media/podcasts")).toBeTruthy();
    expect(
      within(sheet).getByRole("link", { name: "Manage libraries…" }).getAttribute("href"),
    ).toBe("/observatory/settings");
    fireEvent.click(within(sheet).getByRole("button", { name: /Podcasts/ }));
    expect(p.onSelect).toHaveBeenCalledWith(2);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
