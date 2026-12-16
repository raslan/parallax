// @vitest-environment jsdom
import type { ReactNode } from "react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import type { CatalogueRow } from "@/types/catalogue";
import type { LibraryKind, ObsEntry } from "@/types/observatory";
import { useKindFilter } from "./useKindFilter";

vi.mock("sonner", () => ({ toast: { info: vi.fn(), error: vi.fn(), success: vi.fn() } }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

const photo = (id: number, over: Partial<CatalogueRow> = {}): ObsEntry => {
  const row: CatalogueRow = {
    id,
    kind: "image",
    library_id: 1,
    rel_path: `p${id}.jpg`,
    name: `p${id}.jpg`,
    size: 1024,
    has_thumbnail: false,
    has: ["detections"],
    missing: [],
    ...over,
  };
  return {
    relPath: row.rel_path,
    name: row.name,
    kind: row.kind,
    size: 1024,
    mtime: 0,
    width: null,
    height: null,
    duration: null,
    orientation: null,
    takenAt: null,
    missing: false,
    favorite: false,
    row,
  };
};

function setup(initial: LibraryKind = "image") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(
    () => {
      const [kind, setKind] = useState<LibraryKind>(initial);
      return { kind, filter: useKindFilter(kind, setKind, "k", 5) };
    },
    { wrapper },
  );
}

describe("useKindFilter", () => {
  it("offers the fields of the chosen kind", () => {
    const { result } = setup("video");
    expect(result.current.filter.offered.some((f) => f.key === "fps")).toBe(true);
    expect(result.current.filter.offered.some((f) => f.key === "status")).toBe(false);
  });

  it("loads detections only while a condition reads them", async () => {
    const heavy = vi
      .spyOn(api, "getCatalogueHeavy")
      .mockResolvedValue([{ id: 1, detections: [{ label: "FACE_FEMALE", confidence: 0.9 }] }]);
    const { result } = setup("image");
    act(() => {
      result.current.filter.builder.addClause("filename");
    });
    expect(heavy).not.toHaveBeenCalled();

    let id: string | null = null;
    act(() => {
      id = result.current.filter.builder.addClause("label:FACE_FEMALE");
    });
    await waitFor(() => expect(heavy).toHaveBeenCalledWith(5, "image", ["detections"]));
    await waitFor(() => expect(result.current.filter.matches(photo(1))).toBe(true));
    expect(id).not.toBeNull();
    expect(result.current.filter.matches(photo(2))).toBe(false);
  });

  it("drops the conditions the new kind has no field for, and says so", () => {
    const { result } = setup("image");
    vi.spyOn(api, "getCatalogueHeavy").mockResolvedValue([]);
    act(() => {
      result.current.filter.builder.addClause("status");
      result.current.filter.builder.addClause("size");
    });

    act(() => result.current.filter.changeKind("video"));

    expect(result.current.kind).toBe("video");
    expect(result.current.filter.builder.clauses.map((c) => c.fieldKey)).toEqual(["size"]);
    expect(toast.info).toHaveBeenCalledWith("Removed 1 filter that does not apply to videos");
  });

  it("keeps every condition, and says nothing, when the new kind has them all", () => {
    const { result } = setup("video");
    act(() => {
      result.current.filter.builder.addClause("size");
    });

    act(() => result.current.filter.changeKind("all"));

    expect(result.current.filter.builder.clauses).toHaveLength(1);
    expect(toast.info).not.toHaveBeenCalled();
  });
});
