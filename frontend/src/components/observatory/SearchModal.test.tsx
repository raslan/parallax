// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeAll } from "vitest";
import { render, screen, cleanup, within, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { observatoryApi } from "@/lib/api";
import { AudioEngine } from "@/lib/audio/engine";
import { fakeAudio } from "@/lib/audio/testFakes";
import { Folders } from "@/pages/observatory/Folders";

vi.mock("@/hooks/useMediaQuery", () => ({
  useMediaQuery: (q: string) => q.includes("min-width"),
}));

import { mockObservatoryApi } from "@/test/mockObservatoryApi";
import { ObservatoryLayout } from "./ObservatoryLayout";

mockObservatoryApi();

const scrollTo = vi.fn();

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
  HTMLElement.prototype.scrollTo = scrollTo as unknown as typeof HTMLElement.prototype.scrollTo;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  scrollTo.mockClear();
});

function LocationProbe() {
  const { pathname, search } = useLocation();
  return <output data-testid="loc">{pathname + search}</output>;
}

function renderApp() {
  const fake = fakeAudio();
  const engine = new AudioEngine(fake as unknown as HTMLAudioElement, null, (p) => `/f/${p}`);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/observatory/folders"]}>
        <LocationProbe />
        <Routes>
          <Route element={<ObservatoryLayout engine={engine} />}>
            <Route path="/observatory/folders" element={<Folders />} />
            <Route path="/observatory/audio" element={<p>audio page</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { fake };
}

const trigger = () => screen.getByRole("button", { name: "Search your library" });

async function openAndType(text: string) {
  fireEvent.click(trigger());
  const box = await screen.findByRole("searchbox", { name: "Search photos, videos and audio" });
  fireEvent.change(box, { target: { value: text } });
  return box;
}

describe("Observatory search modal", () => {
  it("groups results Videos, Photos, Audio for 'rain'", async () => {
    renderApp();
    await openAndType("rain");
    await screen.findByRole("heading", { name: "Audio" });
    const dialog = screen.getByRole("dialog", { name: "Search" });
    const names = within(dialog)
      .getAllByRole("heading")
      .map((h) => h.textContent)
      .filter((t) => ["Videos", "Photos", "Audio"].includes(t ?? ""));
    expect(names).toEqual(["Videos", "Photos", "Audio"]);
  });

  it("shows nothing but a hint for an empty query", async () => {
    renderApp();
    fireEvent.click(trigger());
    const dialog = await screen.findByRole("dialog", { name: "Search" });
    expect(within(dialog).queryAllByRole("heading")).toHaveLength(0);
    expect(within(dialog).getByText(/type to search/i)).toBeTruthy();
  });

  it("says so when nothing matches", async () => {
    renderApp();
    await openAndType("zzzzzz");
    expect(await screen.findByText("No matches")).toBeTruthy();
  });

  it("opens on / but not while typing in an input or with a dialog open", async () => {
    renderApp();
    const stray = document.createElement("input");
    document.body.append(stray);
    stray.focus();
    fireEvent.keyDown(stray, { key: "/" });
    expect(screen.queryByRole("dialog", { name: "Search" })).toBeNull();
    stray.remove();

    fireEvent.keyDown(document.body, { key: "/" });
    expect(await screen.findByRole("dialog", { name: "Search" })).toBeTruthy();
  });

  it("Escape closes it and returns focus to the trigger", async () => {
    renderApp();
    trigger().focus();
    fireEvent.click(trigger());
    await screen.findByRole("dialog", { name: "Search" });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Search" })).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it("opening a photo shows the viewer over the results, and closing it returns to them", async () => {
    renderApp();
    const box = await openAndType("rain");
    const dialog = await screen.findByRole("dialog", { name: "Search" });
    fireEvent.click(await within(dialog).findByRole("button", { name: "rain over glacier.jpg" }));
    expect(await screen.findByRole("button", { name: "Close viewer" })).toBeTruthy();
    expect(screen.getByTestId("loc").textContent).not.toContain("open=");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Close viewer" })).toBeNull());
    expect(screen.getByRole("dialog", { name: "Search" })).toBeTruthy();
    expect((box as HTMLInputElement).value).toBe("rain");
  });

  it("shows each result's name under its tile, with the full name in the title", async () => {
    renderApp();
    await openAndType("rain");
    const dialog = await screen.findByRole("dialog", { name: "Search" });
    const photo = await within(dialog).findByTitle("rain over glacier.jpg");
    expect(photo.textContent).toBe("rain over glacier.jpg");
    expect(photo.className).toContain("truncate");
    expect(within(dialog).getByTitle("rain on tin roof.flac")).toBeTruthy();
  });

  it("clicking audio plays it without leaving the page", async () => {
    const { fake } = renderApp();
    await openAndType("rain");
    const before = screen.getByTestId("loc").textContent;
    fireEvent.click(await screen.findByRole("button", { name: "Play rain on tin roof.flac" }));
    expect(fake.paused).toBe(false);
    expect(screen.getByTestId("loc").textContent).toBe(before);
    expect(screen.getByRole("dialog", { name: "Search" })).toBeTruthy();
  });

  it("keeps the kind pills reachable when the picked kind has no hits for a later query", async () => {
    renderApp();
    const box = await openAndType("rain");
    await screen.findByRole("heading", { name: "Audio" });
    const pills = within(screen.getByRole("radiogroup", { name: "Result kind" }));
    fireEvent.click(pills.getByRole("radio", { name: "Audio" }));
    fireEvent.change(box, { target: { value: "kyoto" } });
    expect(await screen.findByText("No matches")).toBeTruthy();
    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: "Result kind" })).getByRole("radio", {
        name: "All",
      }),
    );
    expect(
      await within(screen.getByRole("dialog", { name: "Search" })).findByRole("button", {
        name: "Kyoto rain.mp4",
      }),
    ).toBeTruthy();
  });

  it("caps long lists and shows the rest on request", async () => {
    const many = Array.from({ length: 70 }, (_, i) => ({
      relPath: `Clips/clip ${i}.mp4`,
      name: `clip ${i}.mp4`,
      kind: "video" as const,
      size: 1,
      mtime: 0,
      width: 1920,
      height: 1080,
      duration: 5,
      orientation: null,
      takenAt: null,
      missing: false,
      favorite: false,
    }));
    vi.spyOn(observatoryApi, "search").mockResolvedValue({
      folders: [],
      video: many,
      image: [],
      audio: [],
    });
    renderApp();
    await openAndType("clip");
    const dialog = await screen.findByRole("dialog", { name: "Search" });
    await within(dialog).findByRole("button", { name: "clip 0.mp4" });
    expect(dialog.querySelectorAll("[data-ob-entry]")).toHaveLength(60);
    fireEvent.click(within(dialog).getByRole("button", { name: "Show all 70" }));
    expect(dialog.querySelectorAll("[data-ob-entry]")).toHaveLength(70);
  });

  it("dims a missing result and does not open it", async () => {
    renderApp();
    await openAndType("birthday");
    const tile = await screen.findByRole("button", { name: "missing-birthday-toast.mp4" });
    expect(tile.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(tile);
    expect(screen.queryByRole("button", { name: "Close viewer" })).toBeNull();
  });

  it("path segments link to the folder and close the modal", async () => {
    renderApp();
    await openAndType("kyoto");
    const dialog = await screen.findByRole("dialog", { name: "Search" });
    fireEvent.click(await within(dialog).findByRole("link", { name: "Travel" }));
    expect(screen.queryByRole("dialog", { name: "Search" })).toBeNull();
    expect(screen.getByTestId("loc").textContent).toBe("/observatory/folders?root=1&path=Travel");
  });

  it("Go to file navigates with ?focus, and the library scrolls to and highlights the file", async () => {
    renderApp();
    await openAndType("kyoto");
    fireEvent.click(await screen.findByRole("button", { name: /^Go to file .*Kyoto rain\.mp4/ }));
    expect(screen.queryByRole("dialog", { name: "Search" })).toBeNull();
    expect(screen.getByTestId("loc").textContent).toBe(
      "/observatory/folders?root=1&path=Travel%2FJapan%202023&focus=Travel%2FJapan%202023%2FKyoto%20rain.mp4",
    );
    const tile = await screen.findByRole("button", { name: "Kyoto rain.mp4" });
    await waitFor(() => expect(tile.getAttribute("data-highlighted")).toBe("true"));
    expect(scrollTo).toHaveBeenCalled();
  });
});
