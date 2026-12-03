// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, afterAll, beforeAll } from "vitest";
import { render, screen, cleanup, within, fireEvent, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import { AudioEngine } from "@/lib/audio/engine";
import { fakeAudio } from "@/lib/audio/testFakes";
import { useAudioPlayer } from "@/hooks/observatory/useAudioPlayer";
import type { ObsEntry } from "@/types/observatory";

const media = vi.hoisted(() => ({ desktop: true }));
vi.mock("@/hooks/useMediaQuery", () => ({
  useMediaQuery: (q: string) => (q.includes("min-width") ? media.desktop : false),
}));

import { mockObservatoryApi } from "@/test/mockObservatoryApi";
import { ObservatoryLayout } from "./ObservatoryLayout";

mockObservatoryApi();

// The dock's Radix volume slider measures its thumb; jsdom has no ResizeObserver.
/** Observers the shell created, so a test can report a size for what they watch. */
const observers: { cb: ResizeObserverCallback; el: Element }[] = [];

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private cb: ResizeObserverCallback) {}
      observe(el: Element) {
        observers.push({ cb: this.cb, el });
      }
      unobserve() {}
      disconnect() {}
    },
  );
});

afterAll(() => {
  vi.unstubAllGlobals();
});

/** Make every watcher of the dock slot report `height`. */
function reportDockHeight(height: number) {
  act(() => {
    for (const { cb, el } of observers) {
      if (el.getAttribute("data-slot") !== "observatory-dock") continue;
      cb(
        [{ target: el, borderBoxSize: [{ blockSize: height, inlineSize: 0 }] }] as never,
        {} as ResizeObserver,
      );
    }
  });
}

afterEach(() => {
  cleanup();
  media.desktop = true;
});

function renderAt(path: string, engine?: AudioEngine) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/" element={<p>parallax home</p>} />
          <Route element={<ObservatoryLayout engine={engine} />}>
            <Route path="/observatory" element={<Starter />} />
            <Route path="/observatory/folders" element={<p>folders page</p>} />
            <Route path="/observatory/audio" element={<p>audio page</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const rain: ObsEntry = {
  relPath: "Audio/Field recordings/rain.flac",
  name: "rain.flac",
  kind: "audio",
  size: 1,
  mtime: 0,
  width: null,
  height: null,
  duration: 600,
  orientation: null,
  takenAt: null,
  missing: false,
  favorite: false,
};

/** The library page stand-in: a button that starts a queue. */
function Starter() {
  const p = useAudioPlayer();
  return (
    <button
      type="button"
      onClick={() => {
        p.playQueue([rain], 0, 1);
      }}
    >
      start rain
    </button>
  );
}

function withPlayback(desktop = true) {
  media.desktop = desktop;
  const fake = fakeAudio();
  const engine = new AudioEngine(fake as unknown as HTMLAudioElement, null, (p) => `/f/${p}`);
  const view = renderAt("/observatory", engine);
  act(() => {
    screen.getByRole("button", { name: "start rain" }).click();
  });
  return { fake, ...view };
}

describe("ObservatoryLayout audio dock", () => {
  it("shows no dock until something plays", () => {
    renderAt("/observatory");
    expect(screen.queryByRole("region", { name: "Audio player" })).toBeNull();
  });

  it("keeps the same dock mounted across a route change", () => {
    withPlayback();
    const before = screen.getByRole("region", { name: "Audio player" });
    fireEvent.click(within(screen.getByRole("banner")).getByRole("link", { name: "Audio" }));
    expect(screen.getByText("audio page")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Audio player" })).toBe(before);
  });

  it("Space on the dock toggles play", () => {
    const { fake } = withPlayback();
    expect(fake.paused).toBe(false);
    fireEvent.keyDown(screen.getByRole("slider", { name: "Seek" }), { key: " " });
    expect(fake.paused).toBe(true);
    fireEvent.keyDown(screen.getByRole("slider", { name: "Seek" }), { key: " " });
    expect(fake.paused).toBe(false);
  });

  it("the expand button opens the full-screen player and Escape closes it", () => {
    withPlayback();
    fireEvent.click(screen.getByRole("button", { name: "Open full-screen player" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Open full-screen player" }),
    );
  });

  it("opens the full-screen player outside the fixed dock slot, so the tab bar cannot cover it", () => {
    const { container } = withPlayback(false);
    fireEvent.click(screen.getByRole("button", { name: "Open full-screen player" }));
    // A fixed box is a stacking layer: anything inside it stays under the bar above that layer.
    const slot = container.querySelector('[data-slot="observatory-dock"]');
    expect(slot?.contains(screen.getByRole("dialog"))).toBe(false);
  });

  it("closing the player stops it, removes the dock and moves focus to the page", () => {
    const { fake } = withPlayback();
    fireEvent.click(screen.getByRole("button", { name: "Close player" }));
    expect(fake.paused).toBe(true);
    expect(screen.queryByRole("region", { name: "Audio player" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("main"));
  });

  it("closing from full screen does the same, and the next recording opens in the dock", () => {
    const { fake } = withPlayback();
    fireEvent.click(screen.getByRole("button", { name: "Open full-screen player" }));
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Close player" }),
    );
    expect(fake.paused).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("region", { name: "Audio player" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("main"));
    fireEvent.click(screen.getByRole("button", { name: "start rain" }));
    expect(screen.getByRole("region", { name: "Audio player" })).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("sits in flow on wide screens", () => {
    const { container } = withPlayback(true);
    const slot = container.querySelector<HTMLElement>('[data-slot="observatory-dock"]');
    expect(slot?.className).not.toContain("fixed");
    expect(container.querySelector("main")?.style.paddingBottom).toBe("");
  });

  it("floats right above the fixed bottom bar on phones, and the page makes room for it", () => {
    const { container } = withPlayback(false);
    const slot = container.querySelector<HTMLElement>('[data-slot="observatory-dock"]');
    const bar = screen.getByRole("navigation", { name: "Observatory sections" });
    expect(slot?.className).toContain("fixed");
    // The bar is the bar height plus the inset, and the dock sits exactly on top of it: no gap.
    expect(bar.className).toContain("h-[calc(var(--ob-bar-h)+env(safe-area-inset-bottom))]");
    expect(slot?.style.bottom).toBe("calc(var(--ob-bar-h) + env(safe-area-inset-bottom))");
    expect(container.querySelector("main")?.style.paddingBottom).toBe(
      "calc(var(--ob-bar-h) + var(--ob-dock-h) + env(safe-area-inset-bottom))",
    );
  });

  it("pads the phone page by the dock's measured height, and 0 without a dock", () => {
    media.desktop = false;
    const { container } = renderAt("/observatory");
    const shell = container.querySelector<HTMLElement>(".ob-shell");
    expect(shell?.style.getPropertyValue("--ob-dock-h")).toBe("0px");
    act(() => {
      screen.getByRole("button", { name: "start rain" }).click();
    });
    reportDockHeight(190);
    expect(shell?.style.getPropertyValue("--ob-dock-h")).toBe("190px");
    reportDockHeight(0);
    expect(shell?.style.getPropertyValue("--ob-dock-h")).toBe("0px");
  });

  it("publishes the room the phone dock covers, so toasts can clear it, and takes it back", () => {
    const room = () => document.documentElement.style.getPropertyValue("--dock-room");
    const { unmount } = withPlayback(false);
    reportDockHeight(190);
    expect(room()).toBe("190px");
    reportDockHeight(0);
    expect(room()).toBe("");
    reportDockHeight(120);
    unmount();
    expect(room()).toBe("");
  });

  it("publishes no dock room on the desktop layout", () => {
    withPlayback(true);
    reportDockHeight(120);
    expect(document.documentElement.style.getPropertyValue("--dock-room")).toBe("");
  });
});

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

  it("marks the Folders tab active at /observatory/folders", () => {
    renderAt("/observatory/folders");
    const header = screen.getByRole("banner");
    expect(within(header).getByRole("link", { name: "Folders" }).getAttribute("data-active")).toBe(
      "true",
    );
    expect(within(header).getByRole("link", { name: "Library" }).getAttribute("data-active")).toBe(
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
    expect(screen.getByRole("button", { name: "start rain" })).toBeTruthy();
    expect(container.querySelector('[data-slot="observatory-dock"]')).not.toBeNull();
  });

  it("shows no bottom bar on wide screens", () => {
    renderAt("/observatory");
    expect(screen.queryByRole("navigation", { name: "Observatory sections" })).toBeNull();
  });

  it("shows a five-item bottom bar below md", () => {
    media.desktop = false;
    renderAt("/observatory");
    const bar = screen.getByRole("navigation", { name: "Observatory sections" });
    expect(within(bar).getByRole("link", { name: "Library" })).toBeTruthy();
    expect(within(bar).getByRole("link", { name: "Folders" })).toBeTruthy();
    expect(within(bar).getByRole("link", { name: "Audio" })).toBeTruthy();
    expect(within(bar).getByRole("button", { name: "Search" })).toBeTruthy();
    expect(within(bar).getByRole("link", { name: "Parallax" })).toBeTruthy();
    expect(
      within(bar).getAllByRole("link").length + within(bar).getAllByRole("button").length,
    ).toBe(5);
  });
});

describe("ObservatoryLayout current library", () => {
  it("says so when the library in the link is gone, and shows the first one", async () => {
    renderAt("/observatory?root=9");
    const note = await screen.findByRole("status");
    expect(note.textContent).toBe("That library is no longer there. Showing Observatory.");
  });

  it("shows no notice for a library that exists", async () => {
    renderAt("/observatory?root=2");
    await screen.findByRole("button", { name: "Switch library" });
    expect(screen.queryByRole("status")).toBeNull();
  });
});
