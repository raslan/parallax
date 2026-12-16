// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router";
import type { ReactNode } from "react";
import { useLibraryBrowse } from "./useLibraryBrowse";
import type { CatalogueRow } from "@/types/catalogue";

const getCatalogue = vi.fn();

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: { ...actual.api, getCatalogue: (...a: unknown[]) => getCatalogue(...a) as unknown },
  };
});

const row = (rel_path: string): CatalogueRow => ({
  id: 1,
  kind: "video",
  library_id: 1,
  rel_path,
  name: rel_path,
  has_thumbnail: false,
  has: [],
  missing: [],
});

function setup(initial: string, pageKey = "video-files", ids: number[] | null = [1, 2]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initial]}>{children}</MemoryRouter>
    </QueryClientProvider>
  );
  return renderHook(
    ({ key }) => ({
      browse: useLibraryBrowse(key, "video", ids ?? undefined),
      location: useLocation(),
    }),
    { wrapper, initialProps: { key: pageKey } },
  );
}

describe("useLibraryBrowse", () => {
  beforeEach(() => {
    localStorage.clear();
    getCatalogue.mockReset();
    getCatalogue.mockResolvedValue([row("a/x.mp4"), row("a/b/y.mp4")]);
  });

  it("reads the library and folder from the URL and fetches that library", async () => {
    const { result } = setup("/files?lib=2&path=a/b");
    expect(result.current.browse.library).toBe(2);
    expect(result.current.browse.folder).toBe("a/b");
    await waitFor(() => expect(result.current.browse.catalogue.data).toHaveLength(2));
    expect(getCatalogue).toHaveBeenCalledWith(2, "video");
  });

  it("shows the library cards when several libraries exist and none is chosen", () => {
    const { result } = setup("/files");
    expect(result.current.browse.library).toBeNull();
    expect(getCatalogue).not.toHaveBeenCalled();
  });

  it("ignores a library that is not offered", () => {
    expect(setup("/files?lib=9").result.current.browse.library).toBeNull();
  });

  it("opens a single library straight in", async () => {
    const { result } = setup("/files", "video-files", [7]);
    expect(result.current.browse.library).toBe(7);
    await waitFor(() => expect(getCatalogue).toHaveBeenCalledWith(7, "video"));
  });

  it("waits for the library list before choosing", () => {
    const { result } = setup("/files?lib=1", "video-files", null);
    expect(result.current.browse.library).toBeNull();
  });

  it("opens folders by pushing URL entries and clears the path when a library opens", () => {
    const { result } = setup("/files?lib=1");
    act(() => result.current.browse.openFolder("a/b"));
    expect(result.current.location.search).toBe("?lib=1&path=a%2Fb");
    act(() => result.current.browse.openLibrary(2));
    expect(result.current.location.search).toBe("?lib=2");
    act(() => result.current.browse.openLibrary(null));
    expect(result.current.location.search).toBe("");
  });

  it("remembers the scope per page", () => {
    const first = setup("/files", "video-files");
    expect(first.result.current.browse.scope).toBe("folder");
    act(() => first.result.current.browse.setScope("recurse"));
    expect(first.result.current.browse.scope).toBe("recurse");

    expect(setup("/files", "video-files").result.current.browse.scope).toBe("recurse");
    expect(setup("/files", "image-files").result.current.browse.scope).toBe("folder");
  });

  it("falls back to the default for a stored scope it does not know", () => {
    localStorage.setItem("parallax-browse-scope:video-files", "sideways");
    expect(setup("/files").result.current.browse.scope).toBe("folder");
  });

  it("replaces a folder that no longer holds files with the nearest one that does", async () => {
    const { result } = setup("/files?lib=1&path=a/gone/deeper");
    await waitFor(() => expect(result.current.browse.folder).toBe("a"));
    expect(result.current.location.search).toBe("?lib=1&path=a");
  });

  it("falls back to the library root when no ancestor holds files", async () => {
    getCatalogue.mockResolvedValue([row("top.mp4")]);
    const { result } = setup("/files?lib=1&path=gone");
    await waitFor(() => expect(result.current.browse.folder).toBe(""));
    expect(result.current.location.search).toBe("?lib=1");
  });
});
