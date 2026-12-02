// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { SECTIONS } from "./nav-config";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      getJobs: () => Promise.resolve([]),
      getLibraries: () => Promise.resolve([]),
    },
    imageApi: { ...actual.imageApi, listLibraries: () => Promise.resolve([]) },
  };
});
// EventSource + matchMedia stubbed globally in src/test-setup.ts (Task 1).

const media = vi.hoisted(() => ({ desktop: true }));
vi.mock("@/hooks/useMediaQuery", () => ({
  useMediaQuery: (q: string) => (q.includes("min-width") ? media.desktop : false),
}));

import { Header } from "./Header";

afterEach(() => {
  cleanup();
  media.desktop = true;
});

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Header />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Header", () => {
  it("marks the Images tab active on an image route", () => {
    renderAt("/image-duplicates");
    expect(screen.getByRole("link", { name: "Images" }).getAttribute("data-active")).toBe("true");
    expect(screen.getByRole("link", { name: "Videos" }).getAttribute("data-active")).toBe("false");
  });

  it("marks no tab active on /settings", () => {
    renderAt("/settings");
    for (const name of ["Videos", "Images", "Tools"]) {
      expect(screen.getByRole("link", { name }).getAttribute("data-active")).toBe("false");
    }
  });

  it("renders exactly one tab per section", () => {
    renderAt("/files");
    const nav = screen.getByRole("navigation");
    // one <a> per section
    const links = nav.querySelectorAll("a[data-active]");
    expect(links.length).toBe(SECTIONS.length);
  });

  it("links to Observatory from a pill outside the section tabs", () => {
    renderAt("/files");
    const pill = screen.getByRole("link", { name: "Observatory" });
    expect(pill.getAttribute("href")).toBe("/observatory");
    expect(screen.getByRole("navigation").contains(pill)).toBe(false);
  });

  it("leaves the way to Observatory to the bottom bar on a phone", () => {
    media.desktop = false;
    renderAt("/files");
    expect(screen.queryByRole("link", { name: "Observatory" })).toBeNull();
  });

  it("has no open-navigation hamburger", () => {
    renderAt("/files");
    expect(screen.queryByRole("button", { name: /open navigation/i })).toBeNull();
  });
});
