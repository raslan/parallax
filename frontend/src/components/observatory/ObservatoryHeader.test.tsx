// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router";
import { observatoryApi } from "@/lib/api";
import { mockObservatoryApi } from "@/test/mockObservatoryApi";
import { CurrentRootProvider } from "./CurrentRootProvider";
import { ObservatoryHeader } from "./ObservatoryHeader";

const media = vi.hoisted(() => ({ desktop: true }));
vi.mock("@/hooks/useMediaQuery", () => ({
  useMediaQuery: (q: string) => (q.includes("min-width") ? media.desktop : false),
}));

mockObservatoryApi();

afterEach(() => {
  cleanup();
  media.desktop = true;
  localStorage.clear();
  vi.restoreAllMocks();
});

function Loc() {
  const { pathname, search } = useLocation();
  return <output data-testid="loc">{pathname + search}</output>;
}

function renderHeader(url = "/observatory?root=1") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <CurrentRootProvider>
          <ObservatoryHeader onOpenSearch={() => {}} />
          <Loc />
        </CurrentRootProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const oneLibrary = () =>
  vi.spyOn(observatoryApi, "roots").mockResolvedValue([
    {
      id: 4,
      path: "/media/only",
      name: "Only",
      position: 0,
      lastScanAt: null,
      lastScanStatus: null,
      scanActive: false,
      audioStart: null,
      fileCount: 1,
      favorites: 0,
      names: 0,
    },
  ]);

describe("ObservatoryHeader Rescan", () => {
  it.each([true, false])("is there with only one library (desktop: %s)", async (desktop) => {
    media.desktop = desktop;
    oneLibrary();
    const scan = vi.spyOn(observatoryApi, "scan");
    renderHeader("/observatory?root=4");
    fireEvent.click(await screen.findByRole("button", { name: "Rescan" }));
    await waitFor(() => expect(scan).toHaveBeenCalledWith(4));
  });

  it("is there on a library that was never scanned, and on the settings page", async () => {
    oneLibrary(); // lastScanAt and lastScanStatus are null
    renderHeader("/observatory/settings");
    expect(await screen.findByRole("button", { name: "Rescan" })).toBeTruthy();
  });

  it("is not there before any library exists", async () => {
    const roots = vi.spyOn(observatoryApi, "roots").mockResolvedValue([]);
    renderHeader("/observatory");
    await waitFor(() => expect(roots).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Rescan" })).toBeNull();
  });
});

describe("ObservatoryHeader libraries", () => {
  it("always has the gear, linking to settings, even with one library and no switcher", async () => {
    oneLibrary();
    renderHeader("/observatory?root=4");
    const gear = await screen.findByRole("link", { name: "Observatory settings" });
    await waitFor(() => expect(gear.getAttribute("href")).toBe("/observatory/settings"));
    expect(screen.queryByRole("button", { name: "Switch library" })).toBeNull();
  });

  it("the gear is there before any library exists", async () => {
    vi.spyOn(observatoryApi, "roots").mockResolvedValue([]);
    renderHeader("/observatory");
    const gear = await screen.findByRole("link", { name: "Observatory settings" });
    expect(gear.getAttribute("href")).toBe("/observatory/settings");
  });

  it("every link names the current library", async () => {
    renderHeader("/observatory?root=2");
    await waitFor(() =>
      expect(screen.getByRole("link", { name: "Observatory home" }).getAttribute("href")).toBe(
        "/observatory?root=2",
      ),
    );
    expect(screen.getByRole("link", { name: "Library" }).getAttribute("href")).toBe(
      "/observatory?root=2",
    );
    expect(screen.getByRole("link", { name: "Folders" }).getAttribute("href")).toBe(
      "/observatory/folders?root=2",
    );
    expect(screen.getByRole("link", { name: "Audio" }).getAttribute("href")).toBe(
      "/observatory/audio?root=2",
    );
  });

  it("on a wide screen the switcher lists the libraries and choosing one opens it", async () => {
    renderHeader("/observatory/audio?root=1&path=Audio");
    const pill = await screen.findByRole("button", { name: "Switch library" });
    await waitFor(() => expect(pill.textContent).toBe("Observatory"));
    fireEvent.keyDown(pill, { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("menuitem", { name: /Podcasts/ }));
    await waitFor(() =>
      expect(screen.getByTestId("loc").textContent).toBe("/observatory/audio?root=2"),
    );
    expect(localStorage.getItem("parallax-observatory-root")).toBe("2");
  });

  it("on a wide screen has the way back to Parallax, on a phone leaves it to the bottom bar", () => {
    renderHeader();
    expect(screen.getByRole("link", { name: "Parallax" }).getAttribute("href")).toBe("/");
    cleanup();
    media.desktop = false;
    renderHeader();
    expect(screen.queryByRole("link", { name: "Parallax" })).toBeNull();
  });

  it("on a phone the chip opens the bottom sheet with the same list", async () => {
    media.desktop = false;
    renderHeader("/observatory?root=1");
    const chip = await screen.findByRole("button", { name: "Switch library" });
    fireEvent.click(chip);
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByRole("button", { name: /Observatory/ })).toBeTruthy();
    fireEvent.click(within(sheet).getByRole("button", { name: /Podcasts/ }));
    await waitFor(() => expect(screen.getByTestId("loc").textContent).toBe("/observatory?root=2"));
    expect(screen.getByRole("link", { name: "Observatory settings" })).toBeTruthy();
  });
});
