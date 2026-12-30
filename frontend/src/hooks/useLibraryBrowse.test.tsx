// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation, useNavigate } from "react-router";
import type { ReactNode } from "react";
import { useLibraryBrowse } from "./useLibraryBrowse";
import { readPlace } from "@/lib/place";
import type { CatalogueKind, CatalogueRow } from "@/types/catalogue";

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

function setup(initial: string, kind: CatalogueKind = "video", ids: number[] | null = [1, 2]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initial]}>{children}</MemoryRouter>
    </QueryClientProvider>
  );
  return renderHook(
    () => ({
      browse: useLibraryBrowse(kind, ids ?? undefined),
      location: useLocation(),
      navigate: useNavigate(),
    }),
    { wrapper },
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
    const { result } = setup("/files", "video", [7]);
    expect(result.current.browse.library).toBe(7);
    await waitFor(() => expect(getCatalogue).toHaveBeenCalledWith(7, "video"));
  });

  it("waits for the library list before choosing", () => {
    const { result } = setup("/files?lib=1", "video", null);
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

  it("remembers the scope for the section", () => {
    const first = setup("/files");
    expect(first.result.current.browse.scope).toBe("folder");
    act(() => first.result.current.browse.setScope("recurse"));
    expect(first.result.current.browse.scope).toBe("recurse");

    expect(setup("/compress").result.current.browse.scope).toBe("recurse");
    expect(setup("/images", "image").result.current.browse.scope).toBe("folder");
  });

  it("falls back to the default for a stored scope it does not know", () => {
    localStorage.setItem("parallax-browse-scope:video", "sideways");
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

  it("remembers the folder the user opened, for the other pages", async () => {
    const { result } = setup("/files?lib=1&path=a");
    await waitFor(() => expect(readPlace()).toMatchObject({ lib: 1, path: "a" }));
    act(() => result.current.browse.openFolder("a/b"));
    await waitFor(() => expect(readPlace().path).toBe("a/b"));
    act(() => result.current.browse.openLibrary(null));
    expect(readPlace()).toMatchObject({ lib: null, path: "" });
  });

  it("does not forget the folder when this section falls back to a parent", async () => {
    const first = setup("/files?lib=1&path=a/b");
    await waitFor(() => expect(readPlace().path).toBe("a/b"));
    first.unmount();
    getCatalogue.mockResolvedValue([row("a/only.jpg"), row("c/z.jpg")]);
    const { result } = setup("/images?lib=1&path=a/b", "image");
    await waitFor(() => expect(result.current.browse.folder).toBe("a"));
    expect(readPlace().path).toBe("a/b");
    // A folder opened from there is the user's own choice again.
    act(() => result.current.browse.openFolder("c"));
    await waitFor(() => expect(readPlace().path).toBe("c"));
  });

  it("does not forget the library when this section does not have it", async () => {
    const first = setup("/files?lib=2&path=a");
    await waitFor(() => expect(readPlace()).toMatchObject({ lib: 2, path: "a" }));
    first.unmount();
    const { result } = setup("/images?lib=2&path=a", "image", [1]);
    await waitFor(() => expect(result.current.browse.catalogue.data).toBeDefined());
    // Library 1 may have an "a" of its own: it is not the folder the address means.
    expect(result.current.browse).toMatchObject({ library: 1, folder: "" });
    expect(readPlace()).toMatchObject({ lib: 2, path: "a" });
  });
});
