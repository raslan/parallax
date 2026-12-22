// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, api: { bulkShowVideos: vi.fn() } };
});
const env = vi.hoisted(() => ({ ok: true, confirm: vi.fn() }));
vi.mock("@/hooks/useConfirm", () => ({
  useConfirm: () => (opts: unknown) => {
    env.confirm(opts);
    return Promise.resolve(env.ok);
  },
}));
const toastSpy = vi.hoisted(() => ({ warning: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastSpy }));

import { api } from "@/lib/api";
import { useShowEpisodeActions } from "./useShowEpisodeActions";
import type { ShowEpisode } from "@/types/shows";

const rows = (...ids: number[]) => ids.map((id) => ({ id, title: `T${id}` }) as ShowEpisode);
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

beforeEach(() => {
  env.ok = true;
  vi.clearAllMocks();
  vi.mocked(api.bulkShowVideos).mockResolvedValue({ done: [1, 2, 3], skipped: [] });
});
afterEach(cleanup);

describe("useShowEpisodeActions bulk", () => {
  it("confirms a forget with the count, then sends the ids", async () => {
    const { result } = renderHook(() => useShowEpisodeActions(7), { wrapper });
    let ok = false;
    await act(async () => {
      ok = await result.current.forgetMany(rows(1, 2, 3));
    });
    expect(env.confirm).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Forget 3 videos?", destructive: true }),
    );
    expect(api.bulkShowVideos).toHaveBeenCalledWith(7, "forget", [1, 2, 3]);
    expect(ok).toBe(true);
  });

  it("confirms a delete with the count and sends nothing when declined", async () => {
    env.ok = false;
    const { result } = renderHook(() => useShowEpisodeActions(7), { wrapper });
    let ok = true;
    await act(async () => {
      ok = await result.current.removeMany(rows(1));
    });
    expect(env.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: "Delete 1 video?" }));
    expect(api.bulkShowVideos).not.toHaveBeenCalled();
    expect(ok).toBe(false);
  });

  it("asks and deletes once for a double click", async () => {
    const { result } = renderHook(() => useShowEpisodeActions(7), { wrapper });
    await act(async () => {
      const first = result.current.removeMany(rows(1));
      expect(await result.current.removeMany(rows(1))).toBe(false);
      await result.current.remove(rows(1)[0]!);
      await first;
    });
    expect(env.confirm).toHaveBeenCalledTimes(1);
    expect(api.bulkShowVideos).toHaveBeenCalledTimes(1);
  });

  it("downloads again without a prompt and says how many were done when some were skipped", async () => {
    vi.mocked(api.bulkShowVideos).mockResolvedValue({ done: [1], skipped: [2] });
    const { result } = renderHook(() => useShowEpisodeActions(7), { wrapper });
    await act(async () => {
      await result.current.redownloadMany(rows(1, 2));
    });
    expect(env.confirm).not.toHaveBeenCalled();
    expect(toastSpy.warning).toHaveBeenCalledWith("Done 1 of 2.");
  });

  it("reports failure so the pick stays", async () => {
    vi.mocked(api.bulkShowVideos).mockRejectedValue(new Error("boom"));
    const { result } = renderHook(() => useShowEpisodeActions(7), { wrapper });
    let ok = true;
    await act(async () => {
      ok = await result.current.redownloadMany(rows(1));
    });
    expect(ok).toBe(false);
  });
});
