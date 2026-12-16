// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { useLocation } from "react-router";
import { fixtureFolders, mockObservatoryApi } from "@/test/mockObservatoryApi";
import { observatoryWrapper } from "@/test/observatoryWrapper";
import { useAudioView } from "./useAudioView";

mockObservatoryApi();

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function setup(url: string, audioStart: string | null) {
  const folder = fixtureFolders()[1]!;
  // The backend stores and sends a start folder as a full path.
  folder.obs_audio_start = audioStart && `${folder.path}/${audioStart}`;
  const { wrapper } = observatoryWrapper(url);
  return renderHook(() => ({ v: useAudioView(), loc: useLocation() }), { wrapper });
}

describe("useAudioView audio start", () => {
  it("opens in the library's audio start when the URL has no path", async () => {
    const { result } = await setup("/observatory/audio?root=2", "Episodes");
    await waitFor(() => expect(result.current.v.folder.data?.folder.relPath).toBe("Episodes"));
    expect(result.current.v.path).toBe("Episodes");
    expect(result.current.v.entries.map((e) => e.name)).toContain("Pilot.mp3");
  });

  it("an explicit path wins", async () => {
    const { result } = await setup("/observatory/audio?root=2&path=Recipes", "Episodes");
    await waitFor(() => expect(result.current.v.folder.data?.folder.relPath).toBe("Recipes"));
    expect(result.current.v.path).toBe("Recipes");
  });

  it("an empty explicit path is the library's top, not the start", async () => {
    const { result } = await setup("/observatory/audio?root=2&path=", "Episodes");
    await waitFor(() => expect(result.current.v.folder.data?.folder.relPath).toBe(""));
    expect(result.current.v.path).toBe("");
  });

  it("opening the top from the start folder stays at the top", async () => {
    const { result } = await setup("/observatory/audio?root=2", "Episodes");
    await waitFor(() => expect(result.current.v.path).toBe("Episodes"));
    act(() => result.current.v.openFolder(""));
    await waitFor(() => expect(result.current.v.path).toBe(""));
    await waitFor(() => expect(result.current.v.folder.data?.folder.relPath).toBe(""));
  });

  it("a start folder that is gone falls back to the top without an error", async () => {
    const { result } = await setup("/observatory/audio?root=2", "Gone");
    await waitFor(() => expect(result.current.v.folder.data?.folder.relPath).toBe(""));
    expect(result.current.v.path).toBe("");
    expect(result.current.v.folder.isError).toBe(false);
  });

  it("without an audio start it opens at the top", async () => {
    const { result } = await setup("/observatory/audio?root=2", null);
    await waitFor(() => expect(result.current.v.folder.data?.folder.relPath).toBe(""));
  });
});
