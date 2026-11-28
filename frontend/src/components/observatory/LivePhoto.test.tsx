// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ObsEntry } from "@/types/observatory";
import { observatoryApi } from "@/lib/api/observatory";

vi.mock("@/components/VideoJsPlayer", () => ({
  default: () => <div data-testid="player" className="video-js" tabIndex={0} />,
}));

import { ViewerModal } from "./ViewerModal";
import { EntryTile } from "./EntryTile";
import { HOLD_MS } from "./LivePhoto";
import { useMediaFocus } from "@/hooks/observatory/useMediaFocus";

const photo = (over: Partial<ObsEntry> = {}): ObsEntry => ({
  relPath: "trip/a.jpg",
  name: "a.jpg",
  kind: "image",
  size: 1,
  mtime: 1,
  width: 10,
  height: 10,
  duration: null,
  orientation: null,
  takenAt: null,
  missing: false,
  favorite: false,
  ...over,
});

const live = photo({ liveClip: "trip/a.MOV", liveChecked: true });

function open(entry: ObsEntry) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ViewerModal
        rootId={1}
        entries={[entry]}
        index={0}
        onIndexChange={() => {}}
        onClose={() => {}}
      />
    </QueryClientProvider>,
  );
}

function reduced(on: boolean) {
  window.matchMedia = ((q: string) => ({
    matches: on && q.includes("reduce"),
    media: q,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
  HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve());
  vi.useFakeTimers({ shouldAdvanceTime: true });
  reduced(false);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  cleanup();
});

describe("Live Photos", () => {
  it("shows a Live badge on a tile that has a clip, and none otherwise", () => {
    const { rerender } = render(<EntryTile rootId={1} entry={live} onOpen={() => {}} />);
    expect(screen.getByText("Live")).toBeTruthy();
    rerender(<EntryTile rootId={1} entry={photo()} onOpen={() => {}} />);
    expect(screen.queryByText("Live")).toBeNull();
  });

  it("fills the stage so a tall photo is bounded by it, and only the picture takes a press", () => {
    open(live);
    const img = screen.getByRole("img", { name: "a.jpg" });
    const box = img.parentElement as HTMLElement;
    // A content-sized box would make the picture's max-height resolve to none and overflow.
    expect(box.className).toContain("h-full");
    expect(box.className).toContain("pointer-events-none");
    expect(img.className).toContain("pointer-events-auto");
  });

  it("plays the clip while the picture is held and stops on release", () => {
    open(live);
    const img = screen.getByRole("img", { name: "a.jpg" });
    fireEvent.pointerDown(img, { button: 0 });
    expect(screen.queryByTestId("live-clip")).toBeNull();
    act(() => void vi.advanceTimersByTime(HOLD_MS + 10));
    const clip = screen.getByTestId("live-clip") as HTMLVideoElement;
    expect(clip.getAttribute("src")).toContain("path=trip%2Fa.MOV");
    expect(clip.muted).toBe(true);
    fireEvent.pointerUp(img);
    expect(screen.queryByTestId("live-clip")).toBeNull();
  });

  it("a cancelled pointer (the browser took the gesture) stops the clip", () => {
    open(live);
    const img = screen.getByRole("img", { name: "a.jpg" });
    fireEvent.pointerDown(img, { button: 0 });
    act(() => void vi.advanceTimersByTime(HOLD_MS + 10));
    expect(screen.getByTestId("live-clip")).toBeTruthy();
    fireEvent.pointerCancel(img);
    expect(screen.queryByTestId("live-clip")).toBeNull();
  });

  it("the press surface opts out of touch scrolling", () => {
    open(live);
    const surface = screen.getByRole("img", { name: "a.jpg" }).parentElement;
    expect(surface?.className).toContain("touch-none");
  });

  it("a quick press does not play", () => {
    open(live);
    const img = screen.getByRole("img", { name: "a.jpg" });
    fireEvent.pointerDown(img, { button: 0 });
    act(() => void vi.advanceTimersByTime(HOLD_MS - 100));
    fireEvent.pointerUp(img);
    act(() => void vi.advanceTimersByTime(500));
    expect(screen.queryByTestId("live-clip")).toBeNull();
  });

  it("keeps the browser menu from opening on the picture", () => {
    open(live);
    const prevented = !fireEvent.contextMenu(screen.getByRole("img", { name: "a.jpg" }));
    expect(prevented).toBe(true);
  });

  it("the keyboard toggle plays and stops it", () => {
    open(live);
    const toggle = screen.getByRole("button", { name: "Play Live Photo" });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle);
    expect(screen.getByTestId("live-clip")).toBeTruthy();
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(toggle);
    expect(screen.queryByTestId("live-clip")).toBeNull();
  });

  it("under reduced motion a hold does nothing but the toggle still plays", () => {
    reduced(true);
    open(live);
    const img = screen.getByRole("img", { name: "a.jpg" });
    fireEvent.pointerDown(img, { button: 0 });
    act(() => void vi.advanceTimersByTime(HOLD_MS + 10));
    expect(screen.queryByTestId("live-clip")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Play Live Photo" }));
    expect(screen.getByTestId("live-clip")).toBeTruthy();
  });

  it("playing claims video focus, which pauses audio", () => {
    const pauseAudio = vi.fn();
    function Audio() {
      useMediaFocus().registerPause("audio", pauseAudio);
      return null;
    }
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Audio />
        <ViewerModal
          rootId={1}
          entries={[live]}
          index={0}
          onIndexChange={() => {}}
          onClose={() => {}}
        />
      </QueryClientProvider>,
    );
    expect(pauseAudio).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Play Live Photo" }));
    expect(pauseAudio).toHaveBeenCalled();
  });

  it("a photo with no clip is unchanged: no toggle", () => {
    open(photo({ liveChecked: true }));
    expect(screen.queryByRole("button", { name: "Play Live Photo" })).toBeNull();
    expect(screen.getByRole("img", { name: "a.jpg" })).toBeTruthy();
  });

  it("asks the server once for a photo it has not checked, then offers the clip", async () => {
    const ask = vi
      .spyOn(observatoryApi, "liveClips")
      .mockResolvedValue({ clips: { "trip/a.jpg": "trip/a.MOV" } });
    open(photo({ liveChecked: false }));
    expect(ask).toHaveBeenCalledWith(["trip/a.jpg"], 1);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Play Live Photo" })).toBeTruthy(),
    );
    // Finding the clip refreshes the listings; that must not refetch this lookup in a loop.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("does not ask for a checked photo or for a video", () => {
    const ask = vi.spyOn(observatoryApi, "liveClips");
    open(photo({ liveChecked: true }));
    cleanup();
    open(photo({ kind: "video", relPath: "v.mp4", name: "v.mp4" }));
    expect(ask).not.toHaveBeenCalled();
  });
});
