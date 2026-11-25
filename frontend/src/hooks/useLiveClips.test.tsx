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
  it("is empty and not ready while loading, then returns the map", async () => {
    liveClips.mockResolvedValue({ clips: { 2: clip } });
    const { result } = setup([3, 2]);
    expect(result.current).toEqual({ clips: {}, ready: false, settled: false });
    await waitFor(() =>
      expect(result.current).toEqual({ clips: { 2: clip }, ready: true, settled: true }),
    );
  });

  it("stays empty and not ready on error", async () => {
    liveClips.mockRejectedValue(new Error("boom"));
    const { result, client } = setup([1]);
    await waitFor(() => expect(liveClips).toHaveBeenCalled());
    // The rejection settles after the call; wait for the query to reach error.
    await waitFor(() => expect(client.getQueryCache().getAll()[0]?.state.status).toBe("error"));
    expect(result.current).toEqual({ clips: {}, ready: false, settled: true });
  });

  it("is settled but not ready after a failure, and not settled while loading", async () => {
    liveClips.mockRejectedValue(new Error("boom"));
    const { result } = setup([1]);
    expect(result.current.settled).toBe(false);
    await waitFor(() => expect(result.current.settled).toBe(true));
    expect(result.current.ready).toBe(false);
  });

  it("is settled and ready once every chunk succeeded", async () => {
    liveClips.mockResolvedValue({ clips: {} });
    const { result } = setup([1, 600]);
    expect(result.current.settled).toBe(false);
    await waitFor(() => expect(result.current.settled).toBe(true));
    expect(result.current.ready).toBe(true);
  });

  it("is not settled while any one chunk is still loading", async () => {
    let release!: () => void;
    liveClips.mockImplementation((ids) =>
      ids.includes(600)
        ? new Promise((r) => {
            release = () => r({ clips: {} });
          })
        : Promise.resolve({ clips: {} }),
    );
    const { result } = setup([1, 600]);
    await waitFor(() => expect(liveClips).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current.settled).toBe(false);
    release();
    await waitFor(() => expect(result.current.settled).toBe(true));
  });

  it("requests nothing for no ids and is ready", () => {
    const { result } = setup([]);
    expect(liveClips).not.toHaveBeenCalled();
    expect(result.current).toEqual({ clips: {}, ready: true, settled: true });
  });

  it("does not re-request when the same ids arrive in another order", async () => {
    liveClips.mockResolvedValue({ clips: { 2: clip } });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result, rerender } = renderHook(({ ids }) => useLiveClips(ids), {
      wrapper,
      initialProps: { ids: [1, 2, 3] },
    });
    await waitFor(() => expect(result.current.ready).toBe(true));
    rerender({ ids: [3, 1, 2] });
    expect(liveClips).toHaveBeenCalledTimes(1);
    expect(result.current.clips).toEqual({ 2: clip });
  });

  it("requests per id range of 500, never more than 500 ids", async () => {
    liveClips.mockImplementation(async (ids) => ({
      clips: Object.fromEntries(ids.filter((i) => i % 600 === 0).map((i) => [i, clip])),
    }));
    const ids = Array.from({ length: 1201 }, (_, i) => i + 1);
    const { result } = setup(ids);
    await waitFor(() => expect(Object.keys(result.current.clips)).toEqual(["600", "1200"]));
    // Ranges 0-499 (1..499), 500-999 and 1000-1499 (1000..1201).
    expect(liveClips.mock.calls.map(([c]) => c.length)).toEqual([499, 500, 202]);
  });

  it("dedupes repeated ids", async () => {
    liveClips.mockResolvedValue({ clips: {} });
    const { result } = setup([2, 1, 2, 1]);
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(liveClips.mock.calls).toEqual([[[1, 2]]]);
  });

  it("refetches only the range of an added id", async () => {
    liveClips.mockResolvedValue({ clips: {} });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result, rerender } = renderHook(({ ids }) => useLiveClips(ids), {
      wrapper,
      initialProps: { ids: [1, 2, 600, 601] },
    });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(liveClips).toHaveBeenCalledTimes(2);
    rerender({ ids: [1, 2, 3, 600, 601] });
    await waitFor(() => expect(liveClips).toHaveBeenCalledTimes(3));
    expect(liveClips.mock.calls[2]).toEqual([[1, 2, 3]]);
  });
});

describe("qk.imageLiveClips", () => {
  it("sorts ids so order does not matter", () => {
    expect(qk.imageLiveClips([3, 1, 2])).toEqual(qk.imageLiveClips([2, 3, 1]));
    expect(qk.imageLiveClips([3, 1, 2])).toEqual(["images", "live-clips", [1, 2, 3]]);
  });
});
