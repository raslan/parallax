// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, cleanup, act } from "@testing-library/react";
import { StrictMode } from "react";
import type { ReactNode } from "react";

vi.mock("@videojs/react/audio/neutral-skin.css", () => ({}));
vi.mock("@videojs/react/audio", () => ({
  NeutralAudioSkin: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  AudioPlayer: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Audio: ({ src }: { src: string }) => <audio data-testid="audio" src={src} />,
}));
vi.mock("./VolumePersistence", () => ({ VolumePersistence: () => null }));
vi.mock("./PlayOnLoad", () => ({ PlayOnLoad: () => null }));

import VideoJsAudioPlayer from "./VideoJsAudioPlayer";

const pause = vi.fn();
const load = vi.fn();

beforeEach(() => {
  pause.mockClear();
  load.mockClear();
  HTMLMediaElement.prototype.pause = pause;
  HTMLMediaElement.prototype.load = load;
});
afterEach(cleanup);

const player = <VideoJsAudioPlayer streamUrl="/a.mp3" />;
const flush = () => act(() => Promise.resolve());

describe("VideoJsAudioPlayer teardown", () => {
  it("stops and releases the audio when the player really leaves the page", async () => {
    const { container, unmount } = render(player);
    const audio = container.querySelector("audio")!;
    expect(audio.getAttribute("src")).toBe("/a.mp3");
    unmount();
    await flush();
    expect(pause).toHaveBeenCalled();
    expect(audio.hasAttribute("src")).toBe(false);
  });

  it("keeps the source under StrictMode's detach and re-attach of the same element", async () => {
    const { container } = render(<StrictMode>{player}</StrictMode>);
    await flush();
    expect(container.querySelector("audio")!.getAttribute("src")).toBe("/a.mp3");
    expect(load).not.toHaveBeenCalled();
  });
});
