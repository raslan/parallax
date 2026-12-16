// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { fixtureFolders, mockObservatoryApi } from "@/test/mockObservatoryApi";
import { observatoryWrapper } from "@/test/observatoryWrapper";
import { useRoots } from "./useRoots";

mockObservatoryApi();

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function starts(media: string | null, audio: string | null) {
  const folder = fixtureFolders()[0]!;
  folder.obs_media_start = media;
  folder.obs_audio_start = audio;
  const { wrapper } = observatoryWrapper();
  const { result } = renderHook(() => useRoots(), { wrapper });
  await waitFor(() => expect(result.current.data).toBeDefined());
  const root = result.current.data![0]!;
  return [root.mediaStart, root.audioStart];
}

describe("useRoots start folders", () => {
  it("turns the stored full paths into paths inside the library", async () => {
    expect(await starts("/media/observatory/Travel/Japan", "/media/observatory/Audio/")).toEqual([
      "Travel/Japan",
      "Audio",
    ]);
  });

  it("has no start for an unset one or the library's own folder", async () => {
    expect(await starts(null, "/media/observatory")).toEqual([null, null]);
  });

  it("ignores one outside the library, even with a similar name", async () => {
    expect(await starts("/media/observatory-old/Travel", "/elsewhere")).toEqual([null, null]);
  });
});
