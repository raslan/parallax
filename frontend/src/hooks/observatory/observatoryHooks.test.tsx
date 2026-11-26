// @vitest-environment jsdom
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useObservatoryFolder } from "./useObservatoryFolder";
import { useObservatorySearch } from "./useObservatorySearch";
import { useObservatoryFavorites } from "./useObservatoryFavorites";
import { mockObservatoryApi } from "@/test/mockObservatoryApi";
import { useFolderAlias } from "./useFolderAlias";

mockObservatoryApi();

function wrapperFor() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return wrapper;
}

afterEach(cleanup);

describe("observatory hooks", () => {
  it("loads a folder", async () => {
    const { result } = renderHook(() => useObservatoryFolder("Travel"), { wrapper: wrapperFor() });
    expect(result.current.isPending).toBe(true);
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data!.folder.relPath).toBe("Travel");
  });

  it("does not search until the query has text", async () => {
    const { result, rerender } = renderHook(({ q }) => useObservatorySearch(q), {
      wrapper: wrapperFor(),
      initialProps: { q: "  " },
    });
    expect(result.current.fetchStatus).toBe("idle");
    rerender({ q: "rain" });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data!.audio.length).toBeGreaterThan(0);
  });

  it("loads favorites", async () => {
    const { result } = renderHook(() => useObservatoryFavorites(), { wrapper: wrapperFor() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data!.some((e) => e.missing)).toBe(true);
  });

  it("sets an alias and the folder read reflects it", async () => {
    const wrapper = wrapperFor();
    const folder = renderHook(() => useObservatoryFolder("Family"), { wrapper });
    const alias = renderHook(() => useFolderAlias(), { wrapper });
    await waitFor(() => expect(folder.result.current.isSuccess).toBe(true));
    alias.result.current.mutate({ folder: "Family", name: "Us" });
    await waitFor(() => expect(folder.result.current.data!.folder.alias).toBe("Us"));
    alias.result.current.mutate({ folder: "Family", name: null });
    await waitFor(() => expect(folder.result.current.data!.folder.alias).toBeNull());
  });
});
