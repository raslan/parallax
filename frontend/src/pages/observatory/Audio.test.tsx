// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router";
import { AudioPlayerProvider } from "@/components/observatory/AudioPlayerProvider";
import { observatoryApi } from "@/lib/api";
import { AudioEngine } from "@/lib/audio/engine";
import { fakeAudio } from "@/lib/audio/testFakes";
import type { ObsEntry, ObsFolderView } from "@/types/observatory";
import { fileUrl } from "@/lib/observatoryMedia";
import { mockObservatoryApi } from "@/test/mockObservatoryApi";
import { Audio } from "./Audio";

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
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, "matchMedia");
});

/** A matchMedia that says the viewport is wide (at least `sm`). */
function stubWideViewport() {
  window.matchMedia = ((query: string) => ({
    matches: query.includes("min-width"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
}

/** The stand-in audio element of the latest `renderAt`. */
let audio = fakeAudio();

function LocationProbe() {
  return <output data-testid="loc">{useLocation().search}</output>;
}

function renderAt(url: string) {
  audio = fakeAudio();
  const engine = new AudioEngine(audio as unknown as HTMLAudioElement, null, fileUrl);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <LocationProbe />
        <AudioPlayerProvider engine={engine}>
          <div style={{ overflowY: "auto" }}>
            <Audio />
          </div>
        </AudioPlayerProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return engine;
}

const FIELD = "/observatory/audio?path=Audio%2FField%20recordings";

const clip = (name: string, extra: Partial<ObsEntry> = {}): ObsEntry => ({
  relPath: `Audio/Mixed/${name}`,
  name,
  kind: "audio",
  size: 1,
  mtime: 0,
  width: null,
  height: null,
  duration: 60,
  orientation: null,
  takenAt: null,
  missing: false,
  favorite: false,
  ...extra,
});

describe("Audio page", () => {
  it("shows the open folder and its recordings from ?path=", async () => {
    renderAt(FIELD);
    expect(await screen.findByRole("heading", { name: "Field recordings" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Play rain on tin roof.flac" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Play forest at dawn.wav" })).toBeTruthy();
  });

  it("without the strip the name button is the row's only flexible child, so phone names are not halved", async () => {
    renderAt(FIELD);
    const play = await screen.findByRole("button", { name: "Play forest at dawn.wav" });
    const row = play.closest("[data-ob-audio]") as HTMLElement;
    // Between the name button and the duration there is no childless filler element.
    const between = [...row.children].slice(1, -2);
    expect(between.filter((c) => c.children.length === 0 && !c.textContent)).toHaveLength(0);
  });

  it("highlights the ?focus= recording, then drops the param", async () => {
    renderAt(`${FIELD}&focus=Audio%2FField%20recordings%2Fforest%20at%20dawn.wav`);
    const play = await screen.findByRole("button", { name: "Play forest at dawn.wav" });
    const row = play.closest("[data-ob-audio]");
    await waitFor(() => expect(row?.getAttribute("data-highlighted")).toBe("true"));
    await waitFor(() => expect(screen.getByTestId("loc").textContent).not.toContain("focus="), {
      timeout: 4000,
    });
    expect(screen.getByTestId("loc").textContent).toContain("path=");
  });

  it("drops a ?focus= that is not in the folder", async () => {
    renderAt(`${FIELD}&focus=Audio%2Fnope.mp3`);
    await screen.findByRole("heading", { name: "Field recordings" });
    await waitFor(() => expect(screen.getByTestId("loc").textContent).not.toContain("focus="));
  });

  it("lists subfolders as rows with their counts and opens one", async () => {
    renderAt("/observatory/audio?path=Audio");
    const row = await screen.findByRole("button", { name: /Podcasts/ });
    expect(within(row).getByText("2 files")).toBeTruthy();
    fireEvent.click(row);
    expect(await screen.findByRole("heading", { name: "Podcasts" })).toBeTruthy();
  });

  it("playing a row queues the folder's audio from that index", async () => {
    const engine = renderAt(FIELD);
    fireEvent.click(await screen.findByRole("button", { name: "Play forest at dawn.wav" }));
    expect(engine.currentPath).toBe("Audio/Field recordings/forest at dawn.wav");
    expect(engine.index).toBe(1);
    expect(screen.getByRole("button", { name: "Pause forest at dawn.wav" })).toBeTruthy();
  });

  it("draws a waveform only on the row that is playing", async () => {
    stubWideViewport();
    renderAt(FIELD);
    const play = await screen.findByRole("button", { name: "Play forest at dawn.wav" });
    expect(document.querySelectorAll("[data-ob-wave]")).toHaveLength(0);
    fireEvent.click(play);
    await waitFor(() => expect(document.querySelectorAll("[data-ob-wave]")).toHaveLength(1));
    const row = play.closest("[data-ob-audio]")!;
    expect(row.querySelector("[data-ob-wave]")).toBeTruthy();
    // The other rows are still name and star only.
    expect(
      document
        .querySelector('[data-ob-audio="Audio/Field recordings/rain on tin roof.flac"]')
        ?.querySelector("[data-ob-wave]"),
    ).toBeNull();
  });

  it("keeps the name, length and star in the same columns whether or not a row plays", async () => {
    stubWideViewport();
    renderAt(FIELD);
    const forest = await screen.findByRole("button", { name: "Play forest at dawn.wav" });
    const row = () => forest.closest("[data-ob-audio]") as HTMLElement;
    const trailing = () => row().lastElementChild as HTMLElement;
    expect(forest.className).toContain("flex-1");
    expect(forest.className).not.toContain("sm:w-56");
    expect(trailing().className).toContain("ml-auto");
    // Every row reserves the strip slot (an empty one when idle), so nothing reflows on play.
    expect(row().querySelectorAll(":scope > .flex-1")).toHaveLength(2);
    const idleSlot = [...row().children].find(
      (c) => c !== forest && c.classList.contains("flex-1"),
    )!;
    expect(idleSlot.querySelector("[data-ob-wave]")).toBeNull();

    fireEvent.click(forest);
    await waitFor(() => expect(document.querySelectorAll("[data-ob-wave]")).toHaveLength(1));
    expect(forest.className).toContain("flex-1");
    expect(trailing().className).toContain("ml-auto");
    expect(row().querySelectorAll(":scope > .flex-1")).toHaveLength(2);
    const playingSlot = [...row().children].find(
      (c) => c !== forest && c.classList.contains("flex-1"),
    )!;
    expect(playingSlot.querySelector("[data-ob-wave]")).toBeTruthy();
  });

  it("clicking the playing row pauses it", async () => {
    renderAt(FIELD);
    fireEvent.click(await screen.findByRole("button", { name: "Play forest at dawn.wav" }));
    fireEvent.click(screen.getByRole("button", { name: "Pause forest at dawn.wav" }));
    expect(screen.getByRole("button", { name: "Play forest at dawn.wav" })).toBeTruthy();
  });

  it("a row keeps its node and focus when it starts and stops playing", async () => {
    renderAt(FIELD);
    const play = await screen.findByRole("button", { name: "Play forest at dawn.wav" });
    const row = play.closest("[data-ob-audio]");
    play.focus();
    fireEvent.click(play);
    const pause = screen.getByRole("button", { name: "Pause forest at dawn.wav" });
    expect(pause).toBe(play);
    expect(document.activeElement).toBe(play);
    expect(pause.closest("[data-ob-audio]")).toBe(row);
    fireEvent.click(pause);
    expect(screen.getByRole("button", { name: "Play forest at dawn.wav" })).toBe(play);
    expect(document.activeElement).toBe(play);
  });

  describe("playhead of a row's strip", () => {
    const FOREST = "Audio/Field recordings/forest at dawn.wav";
    const head = (relPath: string) =>
      document
        .querySelector(`[data-ob-audio="${relPath}"]`)
        ?.querySelector<HTMLElement>("[data-playhead]")?.style.transform;

    /** Play the forest row to 40 s of 100 s, optionally leaving it paused. */
    async function playForestTo40(pause: boolean) {
      stubWideViewport();
      const engine = renderAt(FIELD);
      audio.duration = 100;
      fireEvent.click(await screen.findByRole("button", { name: "Play forest at dawn.wav" }));
      act(() => {
        engine.seek(40);
      });
      expect(head(FOREST)).toBe("translateX(40%)");
      if (pause) fireEvent.click(screen.getByRole("button", { name: "Pause forest at dawn.wav" }));
      return engine;
    }

    /** Unmount and remount the list, as scrolling away and back (or another view) does. */
    async function remountList() {
      fireEvent.click(screen.getByRole("radio", { name: "Favorites" }));
      fireEvent.click(screen.getByRole("radio", { name: "All" }));
      await screen.findByRole("button", { name: "Play rain on tin roof.flac" });
      expect(document.querySelector(`[data-ob-audio="${FOREST}"]`)).toBeNull();
      fireEvent.click(screen.getByRole("radio", { name: "Browse" }));
      await screen.findByRole("button", { name: /(Play|Pause) forest at dawn/ });
    }

    it("a paused current row that remounts still shows the playhead", async () => {
      await playForestTo40(true);
      await remountList();
      expect(head(FOREST)).toBe("translateX(40%)");
    });

    it("a row that mounts while its file plays mid-track paints the playhead", async () => {
      await playForestTo40(false);
      await remountList();
      expect(head(FOREST)).toBe("translateX(40%)");
    });

    it("a row that stops being current no longer draws a strip", async () => {
      await playForestTo40(false);
      fireEvent.click(screen.getByRole("button", { name: "Play rain on tin roof.flac" }));
      // Only the file being played has a waveform: the old row loses the strip entirely.
      expect(document.querySelector(`[data-ob-audio="${FOREST}"] [data-playhead]`)).toBeNull();
      expect(
        document.querySelector(
          '[data-ob-audio="Audio/Field recordings/rain on tin roof.flac"] [data-ob-wave]',
        ),
      ).toBeTruthy();
    });
  });

  it("opening another folder scrolls the page back to the top", async () => {
    renderAt("/observatory/audio?path=Audio");
    const row = await screen.findByRole("button", { name: /Podcasts/ });
    const scroller = row.closest<HTMLElement>('[style*="overflow-y"]');
    if (!scroller) throw new Error("no scroller");
    let top = 500;
    // jsdom has no Element.scrollTo: a stand-in that records where the page was sent.
    scroller.scrollTo = ((o: ScrollToOptions) => {
      top = o.top ?? 0;
    }) as typeof scroller.scrollTo;
    fireEvent.click(row);
    expect(await screen.findByRole("heading", { name: "Podcasts" })).toBeTruthy();
    expect(top).toBe(0);
  });

  it("a missing row is dimmed and not playable, and stays out of the queue", async () => {
    const view: ObsFolderView = {
      folder: {
        relPath: "Audio/Mixed",
        name: "Mixed",
        alias: null,
        cover: null,
        coverPicked: false,
        latest: null,
        color: null,
        counts: { video: 0, image: 0, audio: 2, folders: 0 },
      },
      breadcrumbs: [{ relPath: "", name: "Library" }],
      subfolders: [],
      entries: [clip("gone.mp3", { missing: true }), clip("here.mp3")],
    };
    vi.spyOn(observatoryApi, "folder").mockResolvedValue(view);
    const engine = renderAt("/observatory/audio?path=Audio%2FMixed");
    const gone = await screen.findByRole("button", { name: "Play gone.mp3" });
    expect(gone.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(gone);
    expect(engine.currentPath).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Play here.mp3" }));
    expect(engine.currentPath).toBe("Audio/Mixed/here.mp3");
    expect(engine.index).toBe(0);
  });

  it("the Favorites view lists only favorite recordings", async () => {
    renderAt(FIELD);
    fireEvent.click(await screen.findByRole("radio", { name: "Favorites" }));
    fireEvent.click(
      within(await screen.findByRole("radiogroup", { name: "Favorites layout" })).getByRole(
        "radio",
        { name: "All" },
      ),
    );
    expect(await screen.findByRole("button", { name: "Play rain on tin roof.flac" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Play forest at dawn.wav" })).toBeNull();
  });

  it("the star toggles the favorite without playing or opening anything", async () => {
    const engine = renderAt(FIELD);
    const star = await screen.findByRole("button", { name: "Favorite forest at dawn.wav" });
    expect(star.getAttribute("aria-pressed")).toBe("false");
    star.focus();
    fireEvent.keyDown(star, { key: " " });
    fireEvent.click(star);
    await waitFor(() => expect(star.getAttribute("aria-pressed")).toBe("true"));
    expect(engine.currentPath).toBeNull();
    fireEvent.click(star);
    await waitFor(() => expect(star.getAttribute("aria-pressed")).toBe("false"));
  });

  it("Favorites By folder lists folders with counts, All names the folder on each row", async () => {
    renderAt(FIELD);
    fireEvent.click(await screen.findByRole("radio", { name: "Favorites" }));
    const row = await screen.findByRole("button", { name: /Field recordings/ });
    expect(within(row).getByText("1 favorite")).toBeTruthy();
    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: "Favorites layout" })).getByRole("radio", {
        name: "All",
      }),
    );
    const label = await screen.findByRole("button", { name: "Open folder Field recordings" });
    expect(label.className).toContain("touch:opacity-100");
    fireEvent.click(label);
    expect(await screen.findByRole("heading", { name: "Field recordings" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Browse" }).getAttribute("aria-checked")).toBe("true");
  });

  it("explains an empty folder", async () => {
    vi.spyOn(observatoryApi, "folder").mockResolvedValue({
      folder: {
        relPath: "Audio/Empty",
        name: "Empty",
        alias: null,
        cover: null,
        coverPicked: false,
        latest: null,
        color: null,
        counts: { video: 0, image: 0, audio: 0, folders: 0 },
      },
      breadcrumbs: [{ relPath: "", name: "Library" }],
      subfolders: [],
      entries: [],
    });
    renderAt("/observatory/audio?path=Audio%2FEmpty");
    expect(await screen.findByText("No recordings here")).toBeTruthy();
  });

  it("shows an error with a retry when the folder fails", async () => {
    vi.spyOn(observatoryApi, "folder").mockRejectedValue(new Error("boom"));
    renderAt(FIELD);
    expect(await screen.findByText("Couldn't open this folder")).toBeTruthy();
  });
});

describe("Audio page with a big folder", () => {
  const big: ObsFolderView = {
    folder: {
      relPath: "Audio/Big",
      name: "Big",
      alias: null,
      cover: null,
      coverPicked: false,
      latest: null,
      color: null,
      counts: { video: 0, image: 0, audio: 1100, folders: 0 },
    },
    breadcrumbs: [{ relPath: "", name: "Library" }],
    subfolders: [],
    entries: Array.from({ length: 1100 }, (_, i) => ({
      ...clip(`take ${String(i).padStart(4, "0")}.wav`),
      relPath: `Audio/Big/take ${String(i).padStart(4, "0")}.wav`,
    })),
  };

  it("mounts only a window of the 1,100 rows", async () => {
    vi.spyOn(observatoryApi, "folder").mockResolvedValue(big);
    renderAt("/observatory/audio?path=Audio%2FBig");
    expect(await screen.findByRole("button", { name: "Play take 0000.wav" })).toBeTruthy();
    const rows = screen.getAllByRole("button", { name: /^Play take/ });
    expect(rows.length).toBeLessThan(40);
    expect(screen.queryByRole("button", { name: "Play take 1099.wav" })).toBeNull();
  });

  it("asks for no peaks until a row plays, then only for the playing row", async () => {
    vi.spyOn(observatoryApi, "folder").mockResolvedValue(big);
    const peaks = vi.spyOn(observatoryApi, "peaks").mockResolvedValue([]);

    stubWideViewport();
    renderAt("/observatory/audio?path=Audio%2FBig");
    const first = await screen.findByRole("button", { name: "Play take 0000.wav" });
    // The listing is name and star only: no row asks for a waveform.
    expect(peaks).not.toHaveBeenCalled();

    fireEvent.click(first);
    await vi.waitFor(() => expect(peaks).toHaveBeenCalledTimes(1));
    expect(peaks.mock.calls[0]![0]).toBe("Audio/Big/take 0000.wav");

    fireEvent.click(screen.getByRole("button", { name: "Play take 0001.wav" }));
    await vi.waitFor(() => expect(peaks).toHaveBeenCalledTimes(2));
    expect(peaks.mock.calls[1]![0]).toBe("Audio/Big/take 0001.wav");
  });
});
