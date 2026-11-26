// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";

const media = vi.hoisted(() => ({ desktop: true }));
vi.mock("@/hooks/useMediaQuery", () => ({
  useMediaQuery: (q: string) => (q.includes("min-width") ? media.desktop : false),
}));

import { ObservatoryLayout } from "./ObservatoryLayout";

afterEach(() => {
  cleanup();
  media.desktop = true;
});

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/" element={<p>parallax home</p>} />
        <Route element={<ObservatoryLayout />}>
          <Route path="/observatory" element={<p>library page</p>} />
          <Route path="/observatory/audio" element={<p>audio page</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe("ObservatoryLayout", () => {
  it("marks the Library tab active at /observatory", () => {
    renderAt("/observatory");
    const header = screen.getByRole("banner");
    expect(within(header).getByRole("link", { name: "Library" }).getAttribute("data-active")).toBe(
      "true",
    );
    expect(within(header).getByRole("link", { name: "Audio" }).getAttribute("data-active")).toBe(
      "false",
    );
  });

  it("marks the Audio tab active at /observatory/audio", () => {
    renderAt("/observatory/audio");
    const header = screen.getByRole("banner");
    expect(within(header).getByRole("link", { name: "Audio" }).getAttribute("data-active")).toBe(
      "true",
    );
  });

  it("links the Parallax pill back to /", () => {
    renderAt("/observatory");
    expect(screen.getByRole("link", { name: "Parallax" }).getAttribute("href")).toBe("/");
  });

  it("does not mount Parallax's own header or sidebar", () => {
    renderAt("/observatory");
    expect(screen.queryByRole("link", { name: "Parallax home" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Settings" })).toBeNull();
    expect(screen.getAllByRole("banner")).toHaveLength(1);
  });

  it("renders the shell root, the page and the dock slot", () => {
    const { container } = renderAt("/observatory");
    expect(container.querySelector(".ob-shell")).not.toBeNull();
    expect(screen.getByText("library page")).toBeTruthy();
    expect(container.querySelector('[data-slot="observatory-dock"]')).not.toBeNull();
  });

  it("shows no bottom bar on wide screens", () => {
    renderAt("/observatory");
    expect(screen.queryByRole("navigation", { name: "Observatory sections" })).toBeNull();
  });

  it("shows a three-item bottom bar below md", () => {
    media.desktop = false;
    renderAt("/observatory");
    const bar = screen.getByRole("navigation", { name: "Observatory sections" });
    expect(within(bar).getByRole("link", { name: "Library" })).toBeTruthy();
    expect(within(bar).getByRole("link", { name: "Audio" })).toBeTruthy();
    expect(within(bar).getByRole("button", { name: "Search" })).toBeTruthy();
    expect(
      within(bar).getAllByRole("link").length + within(bar).getAllByRole("button").length,
    ).toBe(3);
  });
});
