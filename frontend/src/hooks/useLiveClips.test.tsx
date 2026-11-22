// @vitest-environment jsdom
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useLiveClips } from "./useLiveClips";
import { imageApi, qk } from "@/lib/api";

vi.mock("@/lib/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/api")>()),
  imageApi: { liveClips: vi.fn() },
}));

const liveClips = vi.mocked(imageApi.liveClips);
const clip = { clip_name: "a.mov", clip_size: 5, shared: false };

function setup(ids: number[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, ...renderHook(() => useLiveClips(ids), { wrapper }) };
}

afterEach(() => {
  cleanup();
  liveClips.mockReset();
});

describe("useLiveClips", () => {
  it("is empty while loading, then returns the map", async () => {
    liveClips.mockResolvedValue({ clips: { 2: clip } });
    const { result } = setup([3, 2]);
    expect(result.current).toEqual({});
    await waitFor(() => expect(result.current).toEqual({ 2: clip }));
  });

  it("stays empty on error", async () => {
    liveClips.mockRejectedValue(new Error("boom"));
    const { result } = setup([1]);
    await waitFor(() => expect(liveClips).toHaveBeenCalled());
    expect(result.current).toEqual({});
  });

  it("requests nothing for no ids", () => {
    setup([]);
    expect(liveClips).not.toHaveBeenCalled();
  });

  it("requests in chunks of at most 500 ids", async () => {
    liveClips.mockImplementation(async (ids) => ({
      clips: Object.fromEntries(ids.filter((i) => i % 600 === 0).map((i) => [i, clip])),
    }));
    const ids = Array.from({ length: 1201 }, (_, i) => i + 1);
    const { result } = setup(ids);
    await waitFor(() => expect(Object.keys(result.current)).toEqual(["600", "1200"]));
    expect(liveClips.mock.calls.map(([c]) => c.length)).toEqual([500, 500, 201]);
  });
});

describe("qk.imageLiveClips", () => {
  it("sorts ids so order does not matter", () => {
    expect(qk.imageLiveClips([3, 1, 2])).toEqual(qk.imageLiveClips([2, 3, 1]));
    expect(qk.imageLiveClips([3, 1, 2])).toEqual(["images", "live-clips", [1, 2, 3]]);
  });
});
