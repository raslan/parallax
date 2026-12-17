// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, api: { moveShowVideos: vi.fn(), cutShowSeason: vi.fn() } };
});
const env = vi.hoisted(() => ({ ok: true, confirm: vi.fn() }));
vi.mock("@/hooks/useConfirm", () => ({
  useConfirm: () => (opts: unknown) => {
    env.confirm(opts);
    return Promise.resolve(env.ok);
  },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));

import { api } from "@/lib/api";
import { useShowMove } from "./useShowMove";
import type { ShowEpisode } from "@/types/shows";

const ep = (n: number) =>
  ({ id: n, title: `T${n}`, season: 2, episode: n, state: "filed" }) as ShowEpisode;
const all = [1, 2, 3, 4].map(ep);
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

beforeEach(() => {
  env.ok = true;
  env.confirm.mockClear();
  vi.mocked(api.moveShowVideos)
    .mockReset()
    .mockResolvedValue({
      season: 3,
      moved: 1,
      renumbered: 2,
      sources: [2],
      shifted: [2],
      emptied: [],
    });
  vi.mocked(api.cutShowSeason)
    .mockReset()
    .mockResolvedValue({
      season: 3,
      moved: 3,
      renumbered: 0,
      sources: [2],
      shifted: [],
      emptied: [],
    });
});

describe("useShowMove", () => {
  it("previews on the server, confirms with its answer, then moves", async () => {
    const { result } = renderHook(() => useShowMove(7, all), { wrapper });
    await act(() => result.current.moveRows([ep(2)], null));
    expect(env.confirm.mock.calls[0]?.[0]).toMatchObject({
      description:
        "Move 1 episode to a new season. Only this episode moves. Season 2 renumbers to close the gap.",
    });
    expect(api.moveShowVideos).toHaveBeenNthCalledWith(1, 7, [2], null, true);
    expect(api.moveShowVideos).toHaveBeenNthCalledWith(2, 7, [2], null, false);
  });

  it("does not move when the confirm is declined", async () => {
    env.ok = false;
    const { result } = renderHook(() => useShowMove(7, all), { wrapper });
    await act(() => result.current.moveRows([ep(2)], null));
    expect(api.moveShowVideos).toHaveBeenCalledTimes(1);
  });

  it("cuts only after the confirm, and not when it is declined", async () => {
    const { result } = renderHook(() => useShowMove(7, all), { wrapper });
    env.ok = false;
    await act(() => result.current.moves.onCut(ep(2)) as unknown as Promise<void>);
    expect(api.cutShowSeason).toHaveBeenCalledTimes(1);
    expect(api.cutShowSeason).toHaveBeenCalledWith(7, 2, true);
    env.ok = true;
    await act(async () => {
      result.current.moves.onCut(ep(2));
    });
    await vi.waitFor(() => expect(api.cutShowSeason).toHaveBeenCalledWith(7, 2, false));
    expect(env.confirm.mock.calls.at(-1)?.[0].description).toContain("the 2 episodes after it");
  });
});
