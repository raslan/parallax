// @vitest-environment jsdom
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { observatoryApi, qk } from "@/lib/api";
import { useFavoritePaths } from "./useFavoritePaths";

vi.mock("@/lib/api", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/api")>()),
  observatoryApi: { matchFavorites: vi.fn() },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const client = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });

function render(paths: string[], qc = client()) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return renderHook((p: string[]) => useFavoritePaths(p), { wrapper, initialProps: paths });
}

const never = () => new Promise<{ favorites: string[] }>(() => {});

describe("useFavoritePaths", () => {
  it("does not pass an old answer off as known for a grown list", async () => {
    vi.mocked(observatoryApi.matchFavorites).mockResolvedValueOnce({ favorites: ["/m/a.mp4"] });
    const { result, rerender } = render(["/m/a.mp4"]);
    await waitFor(() => expect(result.current.favorites).toBeTruthy());

    vi.mocked(observatoryApi.matchFavorites).mockReturnValue(never());
    rerender(["/m/a.mp4", "/m/b.mp4"]);

    expect(result.current.favorites).toBeUndefined();
    expect(result.current.marks).toEqual(new Set(["/m/a.mp4"]));
  });

  it("does not trust a cached answer before it is read again", () => {
    const qc = client();
    qc.setQueryData(qk.observatory.favoriteMatch(["/m/a.mp4"]), { favorites: [] });
    vi.mocked(observatoryApi.matchFavorites).mockReturnValue(never());
    const { result } = render(["/m/a.mp4"], qc);

    expect(result.current.favorites).toBeUndefined();
    expect(result.current.marks).toBeUndefined();
  });

  it("is unknown until the server answers", async () => {
    vi.mocked(observatoryApi.matchFavorites).mockResolvedValue({ favorites: ["/m/a.mp4"] });
    const { result } = render(["/m/a.mp4", "/m/b.mp4"]);

    expect(result.current.favorites).toBeUndefined();
    await waitFor(() => expect(result.current.favorites).toEqual(new Set(["/m/a.mp4"])));
  });

  it("asks nothing for an empty list", () => {
    const { result } = render([]);

    expect(result.current.favorites).toEqual(new Set());
    expect(observatoryApi.matchFavorites).not.toHaveBeenCalled();
  });

  it("reports a failure with a retry and no favorites", async () => {
    vi.mocked(observatoryApi.matchFavorites).mockRejectedValue(new Error("no stars"));
    const { result } = render(["/m/a.mp4"]);

    await waitFor(() => expect(result.current.error).toBeTruthy());
    expect(result.current.favorites).toBeUndefined();
  });
});
