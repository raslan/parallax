// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { canSetVolume, setAudioSessionType } from "./platform";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("setAudioSessionType", () => {
  it("tells the system the type where the browser has an audio session", () => {
    const audioSession = { type: "auto" };
    vi.stubGlobal("navigator", { audioSession });
    setAudioSessionType("playback");
    expect(audioSession.type).toBe("playback");
    setAudioSessionType("auto");
    expect(audioSession.type).toBe("auto");
  });

  it("does nothing where it has none", () => {
    vi.stubGlobal("navigator", {});
    expect(() => setAudioSessionType("playback")).not.toThrow();
  });
});

describe("canSetVolume", () => {
  it("is true where the volume that was set reads back", () => {
    expect(canSetVolume()).toBe(true);
  });

  it("is false where the platform keeps the volume at full, as iOS does", () => {
    vi.spyOn(HTMLMediaElement.prototype, "volume", "get").mockReturnValue(1);
    expect(canSetVolume()).toBe(false);
  });
});
