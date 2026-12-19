// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, cleanup, act } from "@testing-library/react";
import { StrictMode } from "react";
import type { ReactNode } from "react";

vi.mock("@videojs/react/video/neutral-skin.css", () => ({}));
vi.mock("@videojs/react/video", () => ({
  NeutralVideoSkin: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  VideoPlayer: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Video: ({ src }: { src: string }) => <video data-testid="video" src={src} />,
}));
vi.mock("@videojs/react/media/hls-video", () => ({ HlsVideo: () => null }));
vi.mock("./VolumePersistence", () => ({ VolumePersistence: () => null }));
vi.mock("./PlayOnLoad", () => ({ PlayOnLoad: () => null }));
vi.mock("./TapToPlay", () => ({ TapToPlay: () => null }));
vi.mock("./PlayerSeek", () => ({ PlayerSeek: () => null }));
vi.mock("./PlayerTime", () => ({ PlayerTime: () => null }));
vi.mock("./PlayerControls", () => ({ PlayerControls: () => <span data-testid="controls" /> }));

import VideoJsPlayer from "./VideoJsPlayer";

const pause = vi.fn();
const load = vi.fn();

beforeEach(() => {
  pause.mockClear();
  load.mockClear();
  HTMLMediaElement.prototype.pause = pause;
  HTMLMediaElement.prototype.load = load;
});
afterEach(cleanup);

const player = <VideoJsPlayer streamUrl="/v.mp4" tracks={[]} />;
const flush = () => act(() => Promise.resolve());

describe("VideoJsPlayer tap controls", () => {
  it("leaves the player's controls to the player unless the caller asks to follow them", () => {
    expect(render(player).queryByTestId("controls")).toBeNull();
    cleanup();
    const tapControls = { startHidden: true, request: null, onVisibleChange: () => {} };
    const asked = render(
      <VideoJsPlayer streamUrl="/v.mp4" tracks={[]} tapControls={tapControls} />,
    );
    expect(asked.queryByTestId("controls")).not.toBeNull();
  });
});

describe("VideoJsPlayer teardown", () => {
  it("releases the media element when the player really leaves the page", async () => {
    const { container, unmount } = render(player);
    const video = container.querySelector("video")!;
    expect(video.getAttribute("src")).toBe("/v.mp4");
    unmount();
    await flush();
    expect(pause).toHaveBeenCalled();
    expect(load).toHaveBeenCalled();
    expect(video.hasAttribute("src")).toBe(false);
  });

  it("keeps the source under StrictMode's detach and re-attach of the same element", async () => {
    const { container } = render(<StrictMode>{player}</StrictMode>);
    await flush();
    const video = container.querySelector("video")!;
    expect(video.getAttribute("src")).toBe("/v.mp4");
    expect(load).not.toHaveBeenCalled();
  });
});
