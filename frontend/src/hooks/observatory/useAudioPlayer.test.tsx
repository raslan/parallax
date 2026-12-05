// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes } from "react-router";
import { StrictMode, type ReactNode } from "react";
import { AudioPlayerProvider } from "@/components/observatory/AudioPlayerProvider";
import { observatoryApi } from "@/lib/api/observatory";
import { AudioEngine } from "@/lib/audio/engine";
import {
  FakeAudioContext,
  fakeAudio,
  fakeMediaSession,
  FakeMediaMetadata,
} from "@/lib/audio/testFakes";
import type { ObsEntry } from "@/types/observatory";
import { useMediaFocus } from "./useMediaFocus";
import { useAudioPlayer } from "./useAudioPlayer";
import { useAudioPosition } from "./useAudioPosition";

const entry = (name: string): ObsEntry => ({
  relPath: `rec/${name}`,
  name,
  kind: "audio",
  size: 1,
  mtime: 0,
  width: null,
  height: null,
  duration: 30,
  orientation: null,
  takenAt: null,
  missing: false,
  favorite: false,
});

function setup() {
  const fake = fakeAudio();
  const engine = new AudioEngine(fake as unknown as HTMLAudioElement, null, (p) => `/f/${p}`);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AudioPlayerProvider engine={engine}>{children}</AudioPlayerProvider>
  );
  return { fake, engine, wrapper };
}

beforeEach(() => {
  localStorage.clear();
});
afterEach(cleanup);

describe("useAudioPlayer", () => {
  it("plays a queue, exposes the current entry and toggles", () => {
    const { fake, wrapper } = setup();
    const { result } = renderHook(() => useAudioPlayer(), { wrapper });
    expect(result.current.current).toBeNull();
    act(() => {
      result.current.playQueue([entry("a.mp3"), entry("b.mp3")], 1, 1);
    });
    expect(result.current.current?.name).toBe("b.mp3");
    expect(result.current.playing).toBe(true);
    expect(fake.src).toBe("/f/rec/b.mp3");
    act(() => {
      result.current.toggle();
    });
    expect(result.current.playing).toBe(false);
    act(() => {
      result.current.prev();
    });
    expect(result.current.current?.name).toBe("a.mp3");
  });

  it("has the server get the next recording ready when one starts", () => {
    const prepare = vi.spyOn(observatoryApi, "prepareFile").mockRejectedValue(new Error("off"));
    const { fake, wrapper } = setup();
    const { result } = renderHook(() => useAudioPlayer(), { wrapper });
    act(() => {
      result.current.playQueue([entry("a.opus"), entry("b.opus")], 0, 7);
    });
    expect(prepare).toHaveBeenCalledExactlyOnceWith("rec/b.opus", 7);
    expect(fake.src).toBe("/f/rec/a.opus");
    expect(result.current.playing).toBe(true);
    prepare.mockClear();
    act(() => {
      result.current.next();
    });
    expect(prepare).not.toHaveBeenCalled(); // nothing follows the last one
    prepare.mockRestore();
  });

  it("stop clears the queue", () => {
    const { wrapper } = setup();
    const { result } = renderHook(() => useAudioPlayer(), { wrapper });
    act(() => {
      result.current.playQueue([entry("a.mp3")], 0, 1);
    });
    act(() => {
      result.current.stop();
    });
    expect(result.current.current).toBeNull();
    expect(result.current.queue).toEqual([]);
    expect(result.current.playing).toBe(false);
  });

  it("mirrors speed, boost, repeat and volume", () => {
    const { wrapper } = setup();
    const { result } = renderHook(() => useAudioPlayer(), { wrapper });
    act(() => {
      result.current.setSpeed(1.5);
      result.current.setRepeat("one");
      result.current.setVolume(30);
    });
    expect(result.current.speed).toBe(1.5);
    expect(result.current.repeat).toBe("one");
    expect(result.current.volume).toBe(30);
  });

  it("names the playing recording on the lock screen until the queue is stopped", () => {
    const session = fakeMediaSession();
    vi.stubGlobal("MediaMetadata", FakeMediaMetadata);
    Object.defineProperty(navigator, "mediaSession", { value: session, configurable: true });
    const { wrapper } = setup();
    const { result, unmount } = renderHook(() => useAudioPlayer(), { wrapper });
    act(() => {
      result.current.playQueue([entry("a.mp3"), entry("b.mp3")], 0, 1);
    });
    expect(session.metadata?.title).toBe("a.mp3");
    act(() => {
      session.act("nexttrack");
    });
    expect(result.current.current?.name).toBe("b.mp3");
    expect(session.metadata?.title).toBe("b.mp3");
    act(() => {
      result.current.stop();
    });
    expect(session.metadata).toBeNull();
    expect(session.playbackState).toBe("none");
    unmount();
    expect(session.handlers.size).toBe(0);
    Reflect.deleteProperty(navigator, "mediaSession");
    vi.unstubAllGlobals();
  });

  it("starting audio pauses registered video; opening video pauses audio", () => {
    const { wrapper } = setup();
    const { result } = renderHook(() => ({ p: useAudioPlayer(), f: useMediaFocus() }), { wrapper });
    const pauseVideo = vi.fn();
    const off = result.current.f.registerPause("video", pauseVideo);
    act(() => {
      result.current.p.playQueue([entry("a.mp3")], 0, 1);
    });
    expect(pauseVideo).toHaveBeenCalledTimes(1);
    expect(result.current.p.playing).toBe(true);
    act(() => {
      result.current.f.claim("video");
    });
    expect(result.current.p.playing).toBe(false);
    off();
  });

  it("throws outside the provider", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => renderHook(() => useAudioPlayer())).toThrow();
    spy.mockRestore();
  });
});

describe("AudioPlayerProvider under StrictMode", () => {
  it("still plays and boosts after the double mount, and closes its context on unmount", () => {
    FakeAudioContext.instances = [];
    vi.stubGlobal("AudioContext", FakeAudioContext);
    const play = vi.spyOn(HTMLMediaElement.prototype, "play");
    const { result, unmount } = renderHook(() => useAudioPlayer(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <StrictMode>
          <AudioPlayerProvider>{children}</AudioPlayerProvider>
        </StrictMode>
      ),
    });
    act(() => {
      result.current.playQueue([entry("a.mp3")], 0, 1);
    });
    expect(play).toHaveBeenCalled();
    expect(result.current.current?.name).toBe("a.mp3");
    act(() => {
      result.current.setBoost(300);
    });
    expect(result.current.boost).toBe(300);
    expect(FakeAudioContext.instances).toHaveLength(1);
    unmount();
    expect(FakeAudioContext.instances[0]?.closed).toBe(true);
    vi.unstubAllGlobals();
    play.mockRestore();
  });
});

describe("position ticks", () => {
  it("re-render position readers but not player readers", () => {
    const { fake, wrapper: Wrapper } = setup();
    fake.duration = 100;
    const playerRendered = vi.fn();
    const positionRendered = vi.fn();
    function PlayerReader() {
      useAudioPlayer();
      playerRendered();
      return null;
    }
    function PositionReader() {
      positionRendered();
      return <span data-testid="pos">{useAudioPosition().position}</span>;
    }
    function Controls() {
      const p = useAudioPlayer();
      return (
        <>
          <button
            type="button"
            onClick={() => {
              p.playQueue([entry("a.mp3")], 0, 1);
            }}
          >
            go
          </button>
          <button
            type="button"
            onClick={() => {
              p.seek(50);
            }}
          >
            seek
          </button>
        </>
      );
    }
    render(
      <Wrapper>
        <PlayerReader />
        <PositionReader />
        <Controls />
      </Wrapper>,
    );
    act(() => {
      screen.getByText("go").click();
    });
    playerRendered.mockClear();
    positionRendered.mockClear();
    act(() => {
      screen.getByText("seek").click();
    });
    expect(screen.getByTestId("pos").textContent).toBe("50");
    expect(positionRendered).toHaveBeenCalled();
    expect(playerRendered).not.toHaveBeenCalled();
  });
});

describe("AudioPlayerProvider", () => {
  it("keeps playback state across a route change", () => {
    const { wrapper: Wrapper } = setup();
    function Host() {
      const p = useAudioPlayer();
      return (
        <>
          <button type="button" onClick={() => p.playQueue([entry("a.mp3")], 0, 1)}>
            go
          </button>
          <span data-testid="now">{p.current?.name ?? "none"}</span>
          <Link to="/other">other</Link>
          <Routes>
            <Route path="/" element={<p>first</p>} />
            <Route path="/other" element={<p>second</p>} />
          </Routes>
        </>
      );
    }
    render(
      <MemoryRouter>
        <Wrapper>
          <Host />
        </Wrapper>
      </MemoryRouter>,
    );
    act(() => {
      screen.getByText("go").click();
    });
    expect(screen.getByTestId("now").textContent).toBe("a.mp3");
    act(() => {
      screen.getByText("other").click();
    });
    expect(screen.getByText("second")).toBeTruthy();
    expect(screen.getByTestId("now").textContent).toBe("a.mp3");
  });
});
