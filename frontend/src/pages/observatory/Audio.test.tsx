// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router";
import { AudioPlayerProvider } from "@/components/observatory/AudioPlayerProvider";
import { observatoryApi } from "@/lib/api";
import { AudioEngine } from "@/lib/audio/engine";
import { fakeAudio } from "@/lib/audio/testFakes";
import type { ObsEntry, ObsFolderView } from "@/types/observatory";
import { CurrentRootProvider } from "@/components/observatory/CurrentRootProvider";
import { fileUrl } from "@/lib/observatoryMedia";
import { mockObservatoryApi } from "@/test/mockObservatoryApi";
import {
  chooseInViewOptions,
  closeViewOptions,
  filterByName,
  openViewOptions,
  viewOptionsOffered,
} from "@/test/viewOptions";
import { Audio } from "./Audio";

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
  // jsdom has no scrolling or pointer capture: stand-ins for the sheet and the sort menu.
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.hasPointerCapture = () => false;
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
});

/** The stand-in audio element of the latest `renderAt`. */
let audio = fakeAudio();

function LocationProbe() {
  return <output data-testid="loc">{useLocation().search}</output>;
}

function renderAt(url: string) {
  audio = fakeAudio();
  const engine = new AudioEngine(audio as unknown as HTMLAudioElement, null, (p) => fileUrl(p, 1));
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <LocationProbe />
        <CurrentRootProvider>
          <AudioPlayerProvider engine={engine}>
            <div style={{ overflowY: "auto" }}>
              <Audio />
            </div>
          </AudioPlayerProvider>
        </CurrentRootProvider>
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

  it("the name button is the row's only flexible child, so no name is halved", async () => {
    renderAt(FIELD);
    const play = await screen.findByRole("button", { name: "Play forest at dawn.wav" });
    const row = play.closest("[data-ob-audio]") as HTMLElement;
    // The name button carries `flex-1`; no other direct child may, or it would share the width.
    const flexible = [...row.children].filter((c) => c.classList.contains("flex-1"));
    expect(flexible).toEqual([play]);
  });

  it("renames the open folder from its options menu, and resets the name", async () => {
    const setAlias = vi.spyOn(observatoryApi, "setAlias");
    renderAt(FIELD);
    await screen.findByRole("heading", { name: "Field recordings" });
    const open = async () => {
      const trigger = screen.getByRole("button", { name: "Folder options" });
      fireEvent.keyDown(trigger, { key: "ArrowDown" });
    };
    await open();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Rename" }));
    const input = await screen.findByLabelText("Display name");
    fireEvent.change(input, { target: { value: "  Birdsong  " } });
    fireEvent.submit(input.closest("form")!);
    await waitFor(() =>
      expect(setAlias.mock.calls[0]?.slice(0, 2)).toEqual(["Audio/Field recordings", "Birdsong"]),
    );

    await open();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Reset name" }));
    await waitFor(() =>
      expect(setAlias.mock.calls[1]?.slice(0, 2)).toEqual(["Audio/Field recordings", null]),
    );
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

  it("a mouse-played row does not keep the keyboard ring, a keyboard-played one does", async () => {
    renderAt(FIELD);
    const play = await screen.findByRole("button", { name: "Play forest at dawn.wav" });
    fireEvent.click(play, { detail: 1 });
    expect(document.activeElement).not.toBe(play);
    play.focus();
    fireEvent.click(play, { detail: 0 });
    expect(document.activeElement).toBe(play);
  });

  it("draws no waveform in the listing, not even on the row that is playing", async () => {
    renderAt(FIELD);
    const play = await screen.findByRole("button", { name: "Play forest at dawn.wav" });
    expect(document.querySelectorAll("[data-ob-wave]")).toHaveLength(0);
    fireEvent.click(play);
    await screen.findByRole("button", { name: "Pause forest at dawn.wav" });
    // The waveform lives in the dock and the full-screen player only.
    expect(document.querySelectorAll("[data-ob-audio] [data-ob-wave]")).toHaveLength(0);
  });

  it("the name takes all the room up to the length and star, playing or not", async () => {
    renderAt(FIELD);
    const forest = await screen.findByRole("button", { name: "Play forest at dawn.wav" });
    const row = () => forest.closest("[data-ob-audio]") as HTMLElement;
    const flexible = () => [...row().children].filter((c) => c.classList.contains("flex-1"));
    expect(flexible()).toEqual([forest]);
    expect((row().lastElementChild as HTMLElement).className).toContain("ml-auto");
    fireEvent.click(forest);
    expect(flexible()).toEqual([forest]);
    expect((row().lastElementChild as HTMLElement).className).toContain("ml-auto");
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
        color: null,
        counts: { video: 0, image: 0, audio: 2, folders: 0 },
        inside: { video: 0, image: 0, audio: 2 },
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

  describe("finding a recording", () => {
    const sortBox = () => screen.getByRole("combobox", { name: "Sort" });

    it("has no Feed, and offers sort, name box and filters but no kinds or tile size", async () => {
      renderAt(FIELD);
      await screen.findByRole("button", { name: "Play forest at dawn.wav" });
      expect(screen.queryByRole("button", { name: "Feed" })).toBeNull();
      expect(await viewOptionsOffered()).toEqual({
        switches: [],
        sort: true,
        name: true,
        filters: true,
      });
      fireEvent.click(screen.getByRole("radio", { name: "Favorites" }));
      expect(screen.queryByRole("button", { name: "Feed" })).toBeNull();
      expect((await viewOptionsOffered()).switches).toEqual(["Favorites layout"]);
    });

    it("the quick name box narrows the recordings as you type", async () => {
      renderAt(FIELD);
      await screen.findByRole("button", { name: "Play forest at dawn.wav" });
      await filterByName("RAIN");
      await waitFor(() =>
        expect(screen.queryByRole("button", { name: "Play forest at dawn.wav" })).toBeNull(),
      );
      expect(screen.getByRole("button", { name: "Play rain on tin roof.flac" })).toBeTruthy();
    });

    it("narrows the folder rows too, and says so when no folder or recording matches", async () => {
      renderAt("/observatory/audio?path=Audio");
      await screen.findByRole("button", { name: /Podcasts/ });
      expect(screen.getByRole("button", { name: /Field recordings/ })).toBeTruthy();
      await filterByName("pod");
      await waitFor(() =>
        expect(screen.queryByRole("button", { name: /Field recordings/ })).toBeNull(),
      );
      expect(screen.getByRole("button", { name: /^Podcasts/ })).toBeTruthy();
      await filterByName("no such thing");
      expect(await screen.findByText("Nothing matches")).toBeTruthy();
    });

    it("hides the sort control on a page with only folders", async () => {
      renderAt("/observatory/audio?path=Audio");
      await screen.findByRole("button", { name: /Podcasts/ });
      await openViewOptions();
      expect(screen.queryByRole("combobox", { name: "Sort" })).toBeNull();
      expect(screen.queryByRole("button", { name: /^(Ascending|Descending)/ })).toBeNull();
    });

    it("matches accents however they are typed", async () => {
      renderAt(FIELD);
      await screen.findByRole("button", { name: "Play forest at dawn.wav" });
      await filterByName("cafe\u0301");
      expect(await screen.findByRole("button", { name: /Play Café ambience/ })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Play forest at dawn.wav" })).toBeNull();
    });

    it("says so when nothing matches, and clearing brings the list back", async () => {
      renderAt(FIELD);
      await screen.findByRole("button", { name: "Play forest at dawn.wav" });
      await filterByName("no such recording");
      expect(await screen.findByText("Nothing matches")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Remove Name: no such recording" }));
      expect(await screen.findByRole("button", { name: "Play forest at dawn.wav" })).toBeTruthy();
    });

    it("plays from the narrowed list: Next stays among the matches", async () => {
      const engine = renderAt(FIELD);
      await screen.findByRole("button", { name: "Play forest at dawn.wav" });
      await filterByName("r"); // rain, forest, Lisboa: all contain r
      await filterByName("rain");
      fireEvent.click(await screen.findByRole("button", { name: "Play rain on tin roof.flac" }));
      expect(engine.currentPath).toBe("Audio/Field recordings/rain on tin roof.flac");
      expect(engine.index).toBe(0);
    });

    it("filters on the recording fields, and a name condition narrows", async () => {
      renderAt(FIELD);
      await screen.findByRole("button", { name: "Play forest at dawn.wav" });
      await openViewOptions();
      fireEvent.click(await screen.findByRole("button", { name: "Add filter" }));
      // Recordings have no resolution or capture date, so the sheet does not offer them.
      expect(screen.queryByText("Resolution")).toBeNull();
      expect(screen.getByText("Duration")).toBeTruthy();
      fireEvent.click(await screen.findByText("Name"));
      fireEvent.change(await screen.findByPlaceholderText("Type to match…"), {
        target: { value: "forest" },
      });
      closeViewOptions();
      await waitFor(() =>
        expect(screen.queryByRole("button", { name: "Play rain on tin roof.flac" })).toBeNull(),
      );
      expect(screen.getByRole("button", { name: "Play forest at dawn.wav" })).toBeTruthy();
    });

    it("offers every sort Parallax's file pages do, plus a direction toggle", async () => {
      const folder = vi.spyOn(observatoryApi, "folder");
      renderAt(FIELD);
      await screen.findByRole("button", { name: "Play forest at dawn.wav" });
      await openViewOptions();
      fireEvent.keyDown(sortBox(), { key: "ArrowDown" });
      const options = (await screen.findAllByRole("option")).map((o) => o.textContent);
      expect(options).toEqual([
        "Sort: Name",
        "Sort: Extension",
        "Sort: Size",
        "Sort: Duration",
        "Sort: Bitrate",
        "Sort: Content date",
        "Sort: Added to library",
        "Sort: Date modified",
      ]);
      fireEvent.click(screen.getByRole("option", { name: "Sort: Duration" }));
      // A new key starts in its own direction (longest first), and the arrow says so.
      await waitFor(() =>
        expect(
          folder.mock.calls.some((c) => c[1]?.sort === "duration" && c[1]?.dir === "desc"),
        ).toBe(true),
      );
      const toggle = screen.getByRole("button", { name: "Descending: Z to A, largest first" });
      fireEvent.click(toggle);
      await waitFor(() =>
        expect(
          folder.mock.calls.some((c) => c[1]?.sort === "duration" && c[1]?.dir === "asc"),
        ).toBe(true),
      );
      expect(
        screen.getByRole("button", { name: "Ascending: A to Z, smallest first" }),
      ).toBeTruthy();
    });

    it("sorts, and the choice reaches the folder request", async () => {
      const folder = vi.spyOn(observatoryApi, "folder");
      renderAt(FIELD);
      await screen.findByRole("button", { name: "Play forest at dawn.wav" });
      await openViewOptions();
      fireEvent.keyDown(sortBox(), { key: "ArrowDown" });
      fireEvent.click(await screen.findByRole("option", { name: "Sort: Size" }));
      await waitFor(() => expect(folder.mock.calls.some((c) => c[1]?.sort === "size")).toBe(true));
    });

    it("the quick name box is forgotten when another folder opens", async () => {
      renderAt("/observatory/audio?path=Audio");
      const row = await screen.findByRole("button", { name: /Podcasts/ });
      await filterByName("pod");
      fireEvent.click(row);
      await screen.findByRole("heading", { name: "Podcasts" });
      expect(screen.queryByRole("list", { name: "Active view and filters" })).toBeNull();
      await openViewOptions();
      const box = screen.getByRole("textbox", { name: "Filter by file name" });
      expect((box as HTMLInputElement).value).toBe("");
    });
  });

  it("the Favorites view lists only favorite recordings", async () => {
    renderAt(FIELD);
    fireEvent.click(await screen.findByRole("radio", { name: "Favorites" }));
    await chooseInViewOptions("Favorites layout", "All");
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
    await chooseInViewOptions("Favorites layout", "All");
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
        color: null,
        counts: { video: 0, image: 0, audio: 0, folders: 0 },
        inside: { video: 0, image: 0, audio: 0 },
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
      color: null,
      counts: { video: 0, image: 0, audio: 1100, folders: 0 },
      inside: { video: 0, image: 0, audio: 1100 },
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

  it("the listing never asks for peaks, so a big folder loads at once", async () => {
    vi.spyOn(observatoryApi, "folder").mockResolvedValue(big);
    const peaks = vi.spyOn(observatoryApi, "peaks").mockResolvedValue([]);
    renderAt("/observatory/audio?path=Audio%2FBig");
    fireEvent.click(await screen.findByRole("button", { name: "Play take 0000.wav" }));
    await screen.findByRole("button", { name: "Pause take 0000.wav" });
    expect(peaks).not.toHaveBeenCalled();
  });
});
