// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { useLocation } from "react-router";
import { fixtureFolders, mockObservatoryApi } from "@/test/mockObservatoryApi";
import { observatoryWrapper } from "@/test/observatoryWrapper";
import { useLibraryView } from "./useLibraryView";

mockObservatoryApi();

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function setup(url: string, mediaStart: string | null) {
  const folder = fixtureFolders()[0]!;
  folder.obs_media_start = mediaStart && `${folder.path}/${mediaStart}`;
  const { wrapper } = observatoryWrapper(url);
  return renderHook(() => ({ v: useLibraryView(), loc: useLocation() }), { wrapper });
}

describe("useLibraryView media start", () => {
  it("opens in the library's media start when the URL has no path", async () => {
    const { result } = await setup("/observatory/folders?root=1", "Travel");
    await waitFor(() => expect(result.current.v.folder.data?.folder.relPath).toBe("Travel"));
    expect(result.current.v.path).toBe("Travel");
  });

  it("opening the top from the start folder stays at the top", async () => {
    const { result } = await setup("/observatory/folders?root=1", "Travel");
    await waitFor(() => expect(result.current.v.path).toBe("Travel"));
    act(() => result.current.v.openFolder(""));
    await waitFor(() => expect(result.current.v.folder.data?.folder.relPath).toBe(""));
    expect(result.current.loc.search).toBe("?root=1&path=");
  });

  it("a start folder that is gone falls back to the top without an error", async () => {
    const { result } = await setup("/observatory/folders?root=1", "Nope");
    await waitFor(() => expect(result.current.v.folder.data?.folder.relPath).toBe(""));
    expect(result.current.v.folder.isError).toBe(false);
  });
});
