// @vitest-environment jsdom
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { observatoryApi, qk } from "@/lib/api";
import { useObservatoryFavorites } from "./useObservatoryFavorites";
import { useObservatoryFolder } from "./useObservatoryFolder";
import { useSetFavorite } from "./useSetFavorite";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const hook = renderHook(
    () => ({
      folder: useObservatoryFolder("Travel/Japan 2023"),
      favorites: useObservatoryFavorites(),
      set: useSetFavorite(),
    }),
    { wrapper },
  );
  return { client, ...hook };
}

const TORII = "Travel/Japan 2023/torii gate.jpg";
const starred = (r: ReturnType<typeof setup>["result"]) =>
  r.current.folder.data?.entries.find((x) => x.relPath === TORII)?.favorite;
const inFavorites = (r: ReturnType<typeof setup>["result"]) =>
  r.current.favorites.data?.some((x) => x.relPath === TORII);

describe("useSetFavorite", () => {
  it("flips the star in every cached view before the request answers", async () => {
    let resolve: () => void = () => {};
    vi.spyOn(observatoryApi, "setFavorite").mockImplementation(
      () => new Promise<void>((r) => (resolve = r)),
    );
    const { result } = setup();
    await waitFor(() => expect(result.current.favorites.isSuccess).toBe(true));
    await waitFor(() => expect(result.current.folder.isSuccess).toBe(true));
    expect(starred(result)).toBe(false);

    act(() => result.current.set.mutate({ relPath: TORII, on: true }));
    await waitFor(() => expect(starred(result)).toBe(true));
    expect(inFavorites(result)).toBe(true);
    expect(result.current.set.isPending).toBe(true);
    resolve();
    await waitFor(() => expect(result.current.set.isPending).toBe(false));
  });

  it("rolls back and invalidates when the request fails", async () => {
    vi.spyOn(observatoryApi, "setFavorite").mockRejectedValue(new Error("nope"));
    const { result, client } = setup();
    await waitFor(() => expect(result.current.favorites.isSuccess).toBe(true));
    await waitFor(() => expect(result.current.folder.isSuccess).toBe(true));
    const invalidate = vi.spyOn(client, "invalidateQueries");

    act(() => result.current.set.mutate({ relPath: TORII, on: true }));
    await waitFor(() => expect(result.current.set.isError).toBe(true));
    expect(starred(result)).toBe(false);
    expect(inFavorites(result)).toBeFalsy();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: qk.observatory.all() });
  });
});
