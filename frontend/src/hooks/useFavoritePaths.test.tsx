// @vitest-environment jsdom
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { observatoryApi } from "@/lib/api";
import { useFavoritePaths } from "./useFavoritePaths";

vi.mock("@/lib/api", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/api")>()),
  observatoryApi: { matchFavorites: vi.fn() },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function render(paths: string[]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return renderHook(() => useFavoritePaths(paths), { wrapper });
}

describe("useFavoritePaths", () => {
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
