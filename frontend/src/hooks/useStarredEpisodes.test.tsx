// @vitest-environment jsdom
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { observatoryApi } from "@/lib/api";
import type { ShowEpisode } from "@/types/shows";
import { useStarredEpisodes } from "./useStarredEpisodes";

vi.mock("@/lib/api", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/api")>()),
  observatoryApi: { matchFavorites: vi.fn() },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const episode = (id: number) => ({ id, path: `/s/${id}.mkv` }) as ShowEpisode;

describe("useStarredEpisodes", () => {
  it("leaves a newly listed episode unknown, keeping what was already answered", async () => {
    vi.mocked(observatoryApi.matchFavorites).mockResolvedValueOnce({ favorites: ["/s/1.mkv"] });
    const qc = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    const one = [episode(1)];
    const { result, rerender } = renderHook((e: ShowEpisode[]) => useStarredEpisodes(e), {
      wrapper,
      initialProps: one,
    });
    await waitFor(() => expect(result.current.pending).toBe(false));

    vi.mocked(observatoryApi.matchFavorites).mockReturnValue(new Promise(() => {}));
    rerender([episode(1), episode(2)]);

    expect(result.current.pending).toBe(true);
    expect(result.current.loading).toBe(false);
    expect(result.current.all.map((e) => e.favorite)).toEqual([true, undefined]);
  });
});
