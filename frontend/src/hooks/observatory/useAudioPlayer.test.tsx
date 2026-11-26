// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes } from "react-router";
import type { ReactNode } from "react";
import { AudioPlayerProvider } from "@/components/observatory/AudioPlayerProvider";
import { AudioEngine } from "@/lib/audio/engine";
import { fakeAudio } from "@/lib/audio/testFakes";
import type { ObsEntry } from "@/types/observatory";
import { useMediaFocus } from "./useMediaFocus";
import { useAudioPlayer } from "./useAudioPlayer";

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
      result.current.playQueue([entry("a.mp3"), entry("b.mp3")], 1);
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

  it("stop clears the queue", () => {
    const { wrapper } = setup();
    const { result } = renderHook(() => useAudioPlayer(), { wrapper });
    act(() => {
      result.current.playQueue([entry("a.mp3")], 0);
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

  it("starting audio pauses registered video; opening video pauses audio", () => {
    const { wrapper } = setup();
    const { result } = renderHook(() => ({ p: useAudioPlayer(), f: useMediaFocus() }), { wrapper });
    const pauseVideo = vi.fn();
    const off = result.current.f.registerPause("video", pauseVideo);
    act(() => {
      result.current.p.playQueue([entry("a.mp3")], 0);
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

describe("AudioPlayerProvider", () => {
  it("keeps playback state across a route change", () => {
    const { wrapper: Wrapper } = setup();
    function Host() {
      const p = useAudioPlayer();
      return (
        <>
          <button type="button" onClick={() => p.playQueue([entry("a.mp3")], 0)}>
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
