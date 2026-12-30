// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { act, render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { useEffect, useState } from "react";
import type { TapControls } from "@/components/PlayerControls";
import type { ObsEntry } from "@/types/observatory";

const screenIs = vi.hoisted(() => ({ touch: false }));
vi.mock("@/hooks/useMediaQuery", () => ({
  useMediaQuery: (q: string) => q === "(pointer: coarse)" && screenIs.touch,
}));

const handed = vi.hoisted(() => ({ tapControls: undefined as TapControls | undefined }));
vi.mock("@/components/VideoJsPlayer", () => ({
  default: ({ tapControls }: { tapControls?: TapControls }) => {
    handed.tapControls = tapControls;
    return (
      <div data-testid="player" tabIndex={0} data-ob-player="">
        <video data-testid="media" />
        <span data-testid="player-control" />
        <span data-testid="control-bar" data-interactive="" />
      </div>
    );
  },
}));

const slide = vi.hoisted(() => ({ slideIn: vi.fn(), SLIDE_MS: 220 }));
vi.mock("@/lib/slide", () => slide);
vi.mock("@/hooks/observatory/useSubtitleTracks", () => ({ useSubtitleTracks: () => [] }));

vi.mock("@/hooks/useFileDetails", () => ({
  useFileDetails: (kind: string, id: number) => ({
    data: { path: `${kind} ${id}`, tools: { ffprobe: { data: null, error: `${kind} ${id}` } } },
  }),
}));

import { ViewerModal } from "./ViewerModal";
import { useMediaFocus } from "@/hooks/observatory/useMediaFocus";

const mk = (relPath: string, kind: ObsEntry["kind"]): ObsEntry => ({
  relPath,
  name: relPath,
  kind,
  size: 1,
  mtime: 1,
  width: 100,
  height: 100,
  duration: kind === "video" ? 5 : null,
  orientation: null,
  takenAt: null,
  missing: false,
  favorite: false,
});

const entries = [mk("a.jpg", "image"), mk("b.mp4", "video"), mk("c.jpg", "image")];

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
  screenIs.touch = false;
  handed.tapControls = undefined;
  slide.slideIn.mockClear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Harness({ start }: { start: number }) {
  const [index, setIndex] = useState<number | null>(start);
  return (
    <>
      {entries.map((e) => (
        <button key={e.relPath} data-ob-entry={e.relPath}>
          thumb {e.relPath}
        </button>
      ))}
      {index !== null && (
        <ViewerModal
          rootId={1}
          entries={entries}
          index={index}
          onIndexChange={setIndex}
          onClose={() => setIndex(null)}
        />
      )}
    </>
  );
}

describe("ViewerModal", () => {
  it("shows the position and steps through photos and videos together", async () => {
    render(<Harness start={1} />);
    expect(screen.getByText("2 of 3")).toBeTruthy();
    expect(await screen.findByTestId("player")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("3 of 3")).toBeTruthy();
    expect(screen.getByRole("img", { name: "c.jpg" })).toBeTruthy();
  });

  it("keeps a photo inside the stage so it cannot cover the title bar", () => {
    render(<Harness start={2} />);
    const img = screen.getByRole("img", { name: "c.jpg" });
    const stage = img.closest<HTMLElement>(".h-full")!;
    expect(stage.className).toContain("w-full");
    expect(img.className).toContain("max-h-full");
  });

  it("next from the last video lands on a photo", () => {
    render(<Harness start={1} />);
    fireEvent.keyDown(document, { key: "ArrowRight" });
    expect(screen.getByText("3 of 3")).toBeTruthy();
    expect(screen.queryByTestId("player")).toBeNull();
  });

  it("arrow keys stop at the ends", () => {
    render(<Harness start={0} />);
    fireEvent.keyDown(document, { key: "ArrowLeft" });
    expect(screen.getByText("1 of 3")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Previous" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("Escape closes and returns focus to the thumbnail", async () => {
    render(<Harness start={2} />);
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "thumb c.jpg" }));
  });

  it("opening a video claims video focus (pausing audio)", async () => {
    const pause = vi.fn();
    function Probe() {
      const { registerPause } = useMediaFocus();
      useEffect(() => registerPause("audio", pause), [registerPause]);
      return null;
    }
    render(
      <>
        <Probe />
        <Harness start={1} />
      </>,
    );
    await waitFor(() => expect(pause).toHaveBeenCalled());
  });

  const touch = (x: number, y: number) => ({ touches: [{ clientX: x, clientY: y }] });
  const end = (x: number, y: number) => ({ changedTouches: [{ clientX: x, clientY: y }] });

  it("a horizontal swipe on the stage navigates; a mostly vertical one does not", () => {
    render(<Harness start={0} />);
    const dialog = screen.getByRole("dialog");
    fireEvent.touchStart(dialog, touch(200, 100));
    fireEvent.touchEnd(dialog, end(200, 300));
    expect(screen.getByText("1 of 3")).toBeTruthy();
    fireEvent.touchStart(dialog, touch(200, 100));
    fireEvent.touchEnd(dialog, end(80, 200));
    expect(screen.getByText("1 of 3")).toBeTruthy();
    fireEvent.touchStart(dialog, touch(200, 100));
    fireEvent.touchEnd(dialog, end(80, 110));
    expect(screen.getByText("2 of 3")).toBeTruthy();
  });

  it("a swipe that starts inside the player does not navigate", async () => {
    render(<Harness start={1} />);
    const player = await screen.findByTestId("player");
    fireEvent.touchStart(player, touch(200, 100));
    fireEvent.touchEnd(player, end(80, 100));
    expect(screen.getByText("2 of 3")).toBeTruthy();
  });

  it("arrow keys inside the player seek, they do not change entry", async () => {
    render(<Harness start={1} />);
    const player = await screen.findByTestId("player");
    fireEvent.keyDown(player, { key: "ArrowRight" });
    expect(screen.getByText("2 of 3")).toBeTruthy();
  });

  describe("at a playback boundary", () => {
    const media = async (time: number, duration: number, paused: boolean) => {
      const el = (await screen.findByTestId("media")) as HTMLVideoElement;
      Object.defineProperty(el, "duration", { configurable: true, value: duration });
      Object.defineProperty(el, "currentTime", { configurable: true, value: time, writable: true });
      Object.defineProperty(el, "paused", { configurable: true, value: paused });
      el.pause = vi.fn();
      return el;
    };

    it("an arrow at the end while paused goes to the next file", async () => {
      render(<Harness start={1} />);
      const el = await media(5, 5, true);
      fireEvent.keyDown(el, { key: "ArrowRight" });
      expect(screen.getByText("3 of 3")).toBeTruthy();
    });

    it("an arrow at the end while playing pauses and stays", async () => {
      render(<Harness start={1} />);
      const el = await media(5, 5, false);
      fireEvent.keyDown(el, { key: "ArrowRight" });
      expect(el.pause).toHaveBeenCalledTimes(1);
      expect(screen.getByText("2 of 3")).toBeTruthy();
    });

    it("an arrow at the start while paused goes to the previous file", async () => {
      render(<Harness start={1} />);
      const el = await media(0, 5, true);
      fireEvent.keyDown(el, { key: "ArrowLeft" });
      expect(screen.getByText("1 of 3")).toBeTruthy();
    });

    it("an arrow mid-file is left to the player", async () => {
      render(<Harness start={1} />);
      const el = await media(2, 5, false);
      fireEvent.keyDown(el, { key: "ArrowRight" });
      expect(el.pause).not.toHaveBeenCalled();
      expect(screen.getByText("2 of 3")).toBeTruthy();
    });

    it("a repeated key at the end does not walk to another file", async () => {
      render(<Harness start={1} />);
      const el = await media(5, 5, true);
      fireEvent.keyDown(el, { key: "ArrowRight", repeat: true });
      expect(screen.getByText("2 of 3")).toBeTruthy();
    });

    it("a boundary arrow is captured before the player sees it", async () => {
      render(<Harness start={1} />);
      const el = await media(5, 5, true);
      const player = screen.getByTestId("player");
      const seen = vi.fn();
      player.addEventListener("keydown", seen);
      const notPrevented = fireEvent.keyDown(el, { key: "ArrowRight" });
      expect(notPrevented).toBe(false);
      expect(seen).not.toHaveBeenCalled();
    });

    it("a mid-file arrow seeks five seconds and does not reach the player", async () => {
      render(<Harness start={1} />);
      const el = await media(2, 20, false);
      const player = screen.getByTestId("player");
      const seen = vi.fn();
      player.addEventListener("keydown", seen);
      const notPrevented = fireEvent.keyDown(el, { key: "ArrowRight" });
      expect(el.currentTime).toBe(7);
      expect(notPrevented).toBe(false);
      expect(seen).not.toHaveBeenCalled();
      fireEvent.keyDown(el, { key: "ArrowLeft" });
      expect(el.currentTime).toBe(2);
    });

    it("an arrow on a button or the seek bar seeks five seconds too, not the player's own step", async () => {
      render(<Harness start={1} />);
      const el = await media(10, 20, false);
      const button = document.createElement("button");
      const seek = document.createElement("div");
      seek.setAttribute("role", "slider");
      seek.className = "media-time-slider-thumb";
      screen.getByTestId("player").append(button, seek);
      for (const target of [button, seek]) {
        el.currentTime = 10;
        const seen = vi.fn();
        screen.getByTestId("player").addEventListener("keydown", seen);
        const notPrevented = fireEvent.keyDown(target, { key: "ArrowRight" });
        expect(el.currentTime).toBe(15);
        expect(notPrevented).toBe(false);
        expect(seen).not.toHaveBeenCalled();
      }
    });

    it("an arrow on a control inside the player is not taken as a boundary press", async () => {
      render(<Harness start={1} />);
      await media(5, 5, true);
      const control = screen.getByTestId("player-control");
      control.setAttribute("role", "slider");
      control.setAttribute("tabindex", "0");
      fireEvent.keyDown(control, { key: "ArrowRight" });
      expect(screen.getByText("2 of 3")).toBeTruthy();
    });
  });

  it("Tab from the last focusable wraps to the first", () => {
    render(<Harness start={1} />);
    const items = [
      ...screen.getByRole("dialog").querySelectorAll<HTMLElement>("button:not(:disabled)"),
    ];
    const last = items[items.length - 1]!;
    last.focus();
    fireEvent.keyDown(last, { key: "Tab" });
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(items[0]!, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it("close restores focus to the captured opener when the tile is gone", async () => {
    function Gone() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>opener</button>
          {open && (
            <ViewerModal
              rootId={1}
              entries={entries}
              index={0}
              onIndexChange={() => {}}
              onClose={() => setOpen(false)}
            />
          )}
        </>
      );
    }
    render(<Gone />);
    const opener = screen.getByRole("button", { name: "opener" });
    opener.focus();
    fireEvent.click(opener);
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(opener);
  });

  it("windows the filmstrip for a large folder", () => {
    const big = Array.from({ length: 7000 }, (_, i) => mk(`p${i}.jpg`, "image"));
    render(
      <ViewerModal
        rootId={1}
        entries={big}
        index={3500}
        onIndexChange={() => {}}
        onClose={() => {}}
      />,
    );
    expect(screen.getByText("3501 of 7000")).toBeTruthy();
    expect(screen.getAllByTestId("filmstrip-thumb").length).toBeLessThan(60);
  });

  it("shows each filmstrip item's name under its thumbnail, truncated with the full title", () => {
    render(<Harness start={1} />);
    const thumb = screen.getAllByTestId("filmstrip-thumb")[0]!;
    const name = within(thumb).getByTitle("a.jpg");
    expect(name.textContent).toBe("a.jpg");
    expect(name.className).toContain("truncate");
  });

  describe("with a mouse", () => {
    it("always shows the arrows and leaves the player's controls alone", async () => {
      render(<Harness start={1} />);
      await screen.findByTestId("player");
      expect(screen.getByRole("button", { name: "Next" }).className).not.toContain("opacity-0");
      expect(handed.tapControls).toBeUndefined();
    });
  });

  describe("on a touch screen", () => {
    beforeEach(() => {
      screenIs.touch = true;
    });

    const next = () => screen.getByRole("button", { name: "Next" });
    const hidden = () => next().className.split(" ").includes("opacity-0");
    const at = (x: number, y: number) => ({ clientX: x, clientY: y });

    const tap = (el: Element, heldMs = 50) => {
      const clock = vi.spyOn(Date, "now").mockReturnValue(1000);
      fireEvent.touchStart(el, { touches: [at(100, 100)] });
      clock.mockReturnValue(1000 + heldMs);
      fireEvent.touchEnd(el, { changedTouches: [at(100, 100)] });
      fireEvent.mouseDown(el, at(100, 100));
      fireEvent.click(el, at(100, 100));
      clock.mockRestore();
    };
    const swipeLeft = (el: Element) => {
      fireEvent.touchStart(el, { touches: [at(200, 100)] });
      fireEvent.touchEnd(el, { changedTouches: [at(80, 104)] });
    };
    const photo = () => screen.getByRole("img", { name: "c.jpg" });

    it("starts with only the media: the arrows wait for a tap and the next tap hides them", () => {
      render(<Harness start={2} />);
      expect(hidden()).toBe(true);
      expect(next().className).toContain("pointer-events-none");
      tap(photo());
      expect(hidden()).toBe(false);
      tap(photo());
      expect(hidden()).toBe(true);
    });

    it("a tap beside the media closes the viewer, a swipe that ends there does not", async () => {
      render(<Harness start={2} />);
      const stage = screen.getByRole("dialog").querySelector("[data-ob-stage]")!;
      swipeLeft(stage);
      fireEvent.click(stage, at(80, 104));
      expect(screen.getByRole("dialog")).toBeTruthy();
      tap(stage);
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    });

    it("keeps the close button on screen while the rest is hidden", async () => {
      render(<Harness start={2} />);
      tap(screen.getByRole("button", { name: "Close viewer" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    });

    it("leaves the arrows reachable from the keyboard", () => {
      render(<Harness start={2} />);
      expect(next().className).toContain("focus-visible:opacity-100");
      expect(screen.getByRole("button", { name: "Previous" })).toBeTruthy();
    });

    it("a hold (a Live Photo) is not a tap", () => {
      render(<Harness start={2} />);
      tap(photo(), 600);
      expect(hidden()).toBe(true);
    });

    it("a swipe moves on without showing anything", () => {
      render(<Harness start={0} />);
      swipeLeft(screen.getByRole("img", { name: "a.jpg" }));
      expect(screen.getByText("2 of 3")).toBeTruthy();
      expect(hidden()).toBe(true);
    });

    it("hands the player its controls, hidden, and the arrows follow them", async () => {
      render(<Harness start={1} />);
      await screen.findByTestId("player");
      expect(handed.tapControls?.startHidden).toBe(true);
      expect(hidden()).toBe(true);
      act(() => handed.tapControls!.onVisibleChange(true));
      expect(hidden()).toBe(false);
      act(() => handed.tapControls!.onVisibleChange(false));
      expect(hidden()).toBe(true);
    });

    it("keeps an arrow under the finger when the player hides its controls mid-tap", async () => {
      render(<Harness start={1} />);
      await screen.findByTestId("player");
      act(() => handed.tapControls!.onVisibleChange(true));
      fireEvent.pointerDown(next());
      act(() => handed.tapControls!.onVisibleChange(false));
      expect(next().className).not.toContain("pointer-events-none");
      fireEvent.click(next());
      expect(screen.getByText("3 of 3")).toBeTruthy();
      expect(hidden()).toBe(false);
    });

    it("lets the arrows hide again once a press goes elsewhere", async () => {
      render(<Harness start={1} />);
      await screen.findByTestId("player");
      fireEvent.pointerDown(next());
      expect(hidden()).toBe(false);
      fireEvent.pointerDown(screen.getByTestId("media"));
      expect(hidden()).toBe(true);
    });

    it("leaves a tap on the video to the player", async () => {
      render(<Harness start={1} />);
      tap(await screen.findByTestId("player"));
      expect(handed.tapControls?.request).toBeNull();
      expect(hidden()).toBe(true);
    });

    it("closes on a tap beside the video instead of toggling the controls", async () => {
      render(<Harness start={1} />);
      await screen.findByTestId("player");
      tap(screen.getByRole("dialog").querySelector("[data-ob-stage]")!);
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    });

    it("keeps the end of a swipe from the player, which would take it for a tap", async () => {
      render(<Harness start={1} />);
      const video = await screen.findByTestId("media");
      const seen = vi.fn();
      screen.getByTestId("player").addEventListener("pointerup", seen);
      fireEvent.touchStart(video, { touches: [at(200, 100)] });
      fireEvent.pointerUp(video, at(196, 101));
      expect(seen).toHaveBeenCalledTimes(1);
      fireEvent.touchStart(video, { touches: [at(200, 100)] });
      fireEvent.pointerUp(video, at(80, 104));
      expect(seen).toHaveBeenCalledTimes(1);
      fireEvent.touchEnd(video, { changedTouches: [at(80, 104)] });
      expect(screen.getByText("3 of 3")).toBeTruthy();
      expect(hidden()).toBe(true);
    });

    it("a drag on the video's control bar does not move on", async () => {
      render(<Harness start={1} />);
      await screen.findByTestId("player");
      swipeLeft(screen.getByTestId("control-bar"));
      expect(screen.getByText("2 of 3")).toBeTruthy();
    });
  });

  describe("closing from the backdrop", () => {
    const stage = () => screen.getByRole("dialog").querySelector<HTMLElement>("[data-ob-stage]")!;

    it("a click on the backdrop closes the viewer", async () => {
      render(<Harness start={2} />);
      fireEvent.mouseDown(stage(), { clientX: 4, clientY: 4 });
      fireEvent.click(stage(), { clientX: 4, clientY: 4 });
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    });

    it("a click inside the media box does not close it", () => {
      render(<Harness start={2} />);
      fireEvent.click(screen.getByRole("img", { name: "c.jpg" }));
      expect(screen.getByRole("dialog")).toBeTruthy();
    });

    it("a click beside a portrait photo (the letterbox) closes it", async () => {
      render(<Harness start={2} />);
      const beside = screen.getByRole("img", { name: "c.jpg" }).parentElement!;
      fireEvent.mouseDown(beside, { clientX: 4, clientY: 4 });
      fireEvent.click(beside, { clientX: 4, clientY: 4 });
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    });

    it("clicks on the video player's own controls do not close it", async () => {
      render(<Harness start={1} />);
      const player = await screen.findByTestId("player");
      fireEvent.mouseDown(player, { clientX: 4, clientY: 4 });
      fireEvent.click(player, { clientX: 4, clientY: 4 });
      const control = screen.getByTestId("player-control");
      fireEvent.mouseDown(control, { clientX: 4, clientY: 4 });
      fireEvent.click(control, { clientX: 4, clientY: 4 });
      expect(screen.getByRole("dialog")).toBeTruthy();
    });

    it("clicks on the title and the filmstrip do not close it", () => {
      render(<Harness start={1} />);
      fireEvent.click(screen.getByText("2 of 3"));
      fireEvent.click(screen.getAllByTestId("filmstrip-thumb")[0]!);
      expect(screen.getByRole("dialog")).toBeTruthy();
    });

    it("a swipe that ends on the backdrop does not also close it", () => {
      render(<Harness start={0} />);
      const dialog = screen.getByRole("dialog");
      fireEvent.touchStart(dialog, touch(200, 100));
      fireEvent.touchEnd(dialog, end(80, 110));
      fireEvent.click(stage(), { clientX: 80, clientY: 110 });
      expect(screen.getByRole("dialog")).toBeTruthy();
    });

    it("a drag that ends on the backdrop does not close it", () => {
      render(<Harness start={2} />);
      fireEvent.mouseDown(stage(), { clientX: 100, clientY: 100 });
      fireEvent.click(stage(), { clientX: 100, clientY: 300 });
      expect(screen.getByRole("dialog")).toBeTruthy();
    });

    it("does not close while text is selected", () => {
      const selection = vi.spyOn(window, "getSelection").mockReturnValue({
        toString: () => "selected text",
      } as Selection);
      try {
        render(<Harness start={2} />);
        fireEvent.mouseDown(stage(), { clientX: 4, clientY: 4 });
        fireEvent.click(stage(), { clientX: 4, clientY: 4 });
        expect(screen.getByRole("dialog")).toBeTruthy();
      } finally {
        selection.mockRestore();
      }
    });
  });

  describe("Feed variant", () => {
    const folder = (label: string, onOpen = vi.fn()) => ({ label, onOpen });
    function FeedHarness({
      start,
      feed = true,
      onFeedChange,
      onClose = () => {},
      getFolder,
      entries: shown = entries,
    }: {
      entries?: ObsEntry[];
      start: number;
      feed?: boolean;
      onFeedChange?: (on: boolean) => void;
      onClose?: () => void;
      getFolder?: (i: number) => { label: string; onOpen: () => void } | null;
    }) {
      const [index, setIndex] = useState(start);
      return (
        <ViewerModal
          rootId={1}
          entries={shown}
          index={index}
          onIndexChange={setIndex}
          onClose={onClose}
          onToggleFavorite={() => {}}
          feed={feed}
          onFeedChange={onFeedChange}
          getFolder={getFolder}
        />
      );
    }
    const current = (name: string) => screen.getByRole("dialog", { name });
    const overlay = () => screen.getByRole("dialog").querySelector("[data-ob-feed-overlay]")!;

    it("shows the file full-bleed with its name and folder, and no position, filmstrip or arrows", () => {
      render(<FeedHarness start={0} getFolder={() => folder("Holiday")} />);
      expect(screen.queryByText("1 of 3")).toBeNull();
      expect(screen.queryByRole("group", { name: "Filmstrip" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Previous" })).toBeNull();
      expect(current("a.jpg")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Holiday" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Favorite a.jpg" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Close viewer" })).toBeTruthy();
    });

    it("never darkens the picture: the overlay has no background layer", () => {
      render(<FeedHarness start={0} getFolder={() => folder("Holiday")} />);
      const layers = [overlay(), ...overlay().querySelectorAll("*")].filter((n) =>
        n.className
          .toString()
          .split(" ")
          .some((c) => c.startsWith("bg-") || c.startsWith("from-")),
      );
      expect(layers).toEqual([]);
    });

    it("tapping the folder name opens that folder and does not just close the viewer", () => {
      const onOpen = vi.fn();
      const onClose = vi.fn();
      render(
        <FeedHarness start={0} onClose={onClose} getFolder={() => folder("Holiday", onOpen)} />,
      );
      fireEvent.click(screen.getByRole("button", { name: "Holiday" }));
      expect(onOpen).toHaveBeenCalledTimes(1);
      expect(onClose).not.toHaveBeenCalled();
    });

    it("has no folder line when the page gives none", () => {
      render(<FeedHarness start={0} getFolder={() => null} />);
      expect(screen.getByRole("button", { name: "Close viewer" })).toBeTruthy();
      expect(overlay().querySelectorAll("button[data-ob-folder]")).toHaveLength(0);
    });

    describe("the Feed toggle", () => {
      it("is offered only where the page can switch", () => {
        render(<FeedHarness start={0} feed={false} />);
        expect(screen.queryByRole("button", { name: "Feed" })).toBeNull();
      });

      it("switches into Feed from the regular viewer and back out of it", () => {
        const onFeedChange = vi.fn();
        const { unmount } = render(
          <FeedHarness start={0} feed={false} onFeedChange={onFeedChange} />,
        );
        expect(screen.getByText("1 of 3")).toBeTruthy();
        const regular = screen.getByRole("button", { name: "Feed" });
        expect(regular.getAttribute("aria-pressed")).toBe("false");
        fireEvent.click(regular);
        expect(onFeedChange).toHaveBeenLastCalledWith(true);
        unmount();
        render(<FeedHarness start={0} feed onFeedChange={onFeedChange} />);
        const inFeed = screen.getByRole("button", { name: "Feed" });
        expect(inFeed.getAttribute("aria-pressed")).toBe("true");
        fireEvent.click(inFeed);
        expect(onFeedChange).toHaveBeenLastCalledWith(false);
      });
    });

    describe("stepping", () => {
      const touch = (x: number, y: number) => ({ touches: [{ clientX: x, clientY: y }] });
      const end = (x: number, y: number) => ({ changedTouches: [{ clientX: x, clientY: y }] });
      beforeEach(() => {
        screenIs.touch = true;
      });

      it("a swipe up goes to the next file and a swipe down to the previous one", () => {
        render(<FeedHarness start={1} />);
        const dialog = screen.getByRole("dialog");
        fireEvent.touchStart(dialog, touch(200, 400));
        fireEvent.touchEnd(dialog, end(204, 330));
        current("c.jpg");
        fireEvent.touchStart(dialog, touch(200, 200));
        fireEvent.touchEnd(dialog, end(196, 280));
        current("b.mp4");
      });

      it("a sideways swipe does nothing", () => {
        render(<FeedHarness start={1} />);
        const dialog = screen.getByRole("dialog");
        fireEvent.touchStart(dialog, touch(300, 300));
        fireEvent.touchEnd(dialog, end(180, 304));
        current("b.mp4");
      });

      it("a swipe up on the last file stays put", () => {
        render(<FeedHarness start={2} />);
        const dialog = screen.getByRole("dialog");
        fireEvent.touchStart(dialog, touch(200, 400));
        fireEvent.touchEnd(dialog, end(200, 320));
        current("c.jpg");
      });

      it("ArrowDown and ArrowUp step, and the next file slides in", () => {
        render(<FeedHarness start={0} />);
        expect(slide.slideIn).not.toHaveBeenCalled();
        fireEvent.keyDown(document, { key: "ArrowDown" });
        current("b.mp4");
        expect(slide.slideIn).toHaveBeenLastCalledWith(expect.any(HTMLElement), 1);
        fireEvent.keyDown(document, { key: "ArrowUp" });
        current("a.jpg");
        expect(slide.slideIn).toHaveBeenLastCalledWith(expect.any(HTMLElement), -1);
      });

      it("the regular viewer ignores ArrowDown", () => {
        render(<FeedHarness start={0} feed={false} />);
        fireEvent.keyDown(document, { key: "ArrowDown" });
        expect(screen.getByText("1 of 3")).toBeTruthy();
      });
    });

    it("a click beside the picture (the old backdrop) does not close it", () => {
      screenIs.touch = false;
      const onClose = vi.fn();
      render(<FeedHarness start={0} onClose={onClose} />);
      const stage = screen.getByRole("dialog").querySelector("[data-ob-stage]")!;
      fireEvent.mouseDown(stage, { clientX: 4, clientY: 4 });
      fireEvent.click(stage, { clientX: 4, clientY: 4 });
      expect(onClose).not.toHaveBeenCalled();
    });

    it("a Live Photo keeps its Live control", () => {
      render(<FeedHarness start={0} entries={[{ ...entries[0]!, liveClip: "a.mov" }]} />);
      expect(
        within(overlay() as HTMLElement).getByRole("button", { name: "Play Live Photo" }),
      ).toBeTruthy();
    });

    describe("a paused video", () => {
      it("shows a play button that starts it", async () => {
        render(<FeedHarness start={1} />);
        const video = (await screen.findByTestId("media")) as HTMLVideoElement;
        const play = vi.fn(() => Promise.resolve());
        video.play = play;
        fireEvent.click(await screen.findByRole("button", { name: "Play" }));
        expect(play).toHaveBeenCalledTimes(1);
      });

      it("is not shown over a photo or in the regular viewer", async () => {
        render(<FeedHarness start={0} />);
        expect(screen.queryByRole("button", { name: "Play" })).toBeNull();
        cleanup();
        render(<FeedHarness start={1} feed={false} />);
        await screen.findByTestId("media");
        expect(screen.queryByRole("button", { name: "Play" })).toBeNull();
      });
    });
  });
});

describe("ViewerModal file details", () => {
  const row = (id: number) =>
    ({ id, kind: "image", library_id: 1, rel_path: "a.jpg", name: "a.jpg" }) as ObsEntry["row"];
  const withRows = [
    { ...mk("a.jpg", "image"), row: row(11) },
    { ...mk("b.jpg", "image"), row: row(12) },
    { ...mk("gone.jpg", "image"), row: row(13), missing: true },
  ];
  const show = (index: number, onClose = vi.fn(), feed = false) =>
    render(
      <ViewerModal
        rootId={1}
        entries={withRows}
        index={index}
        feed={feed}
        onIndexChange={() => {}}
        onClose={onClose}
      />,
    );

  it("stays open and follows the file when you step", () => {
    const view = show(0);
    fireEvent.click(screen.getByRole("button", { name: "File details" }));
    expect(screen.getByText("image 11")).toBeTruthy();
    view.rerender(
      <ViewerModal
        rootId={1}
        entries={withRows}
        index={1}
        onIndexChange={() => {}}
        onClose={() => {}}
      />,
    );
    expect(screen.getByText("image 12")).toBeTruthy();
  });

  it("a click inside it does not close the viewer", () => {
    const onClose = vi.fn();
    show(0, onClose);
    fireEvent.click(screen.getByRole("button", { name: "File details" }));
    const text = screen.getByText("image 11");
    fireEvent.mouseDown(text);
    fireEvent.click(text);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("is offered in Feed, and not for a file that is gone", () => {
    const view = show(0, vi.fn(), true);
    expect(screen.getByRole("button", { name: "File details" })).toBeTruthy();
    view.unmount();
    show(2);
    expect(screen.queryByRole("button", { name: "File details" })).toBeNull();
  });
});
