// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import type { CatalogueRow } from "@/types/catalogue";
import type { VideoFile } from "@/types/file";

const calls = vi.hoisted(() => ({ heavy: vi.fn(), find: vi.fn() }));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    observatoryApi: {
      data: () =>
        Promise.resolve({
          favorites: [{ path: "a.mkv", createdAt: "" }],
          aliases: [],
          covers: [],
        }),
    },
    api: {
      ...actual.api,
      getLibraryFolders: () =>
        Promise.resolve([
          { id: 1, name: "Movies", path: "/media/movies", libraries: [{ kind: "video", id: 10 }] },
        ]),
      getLibraries: () =>
        Promise.resolve([{ id: 10, name: "Movies", path: "/media/movies", file_count: 2 }]),
      getCatalogue: () => Promise.resolve([row(1, "a.mkv"), row(2, "sub/b.mkv")]),
      getCatalogueHeavy: (...a: unknown[]) => calls.heavy(...a) as unknown,
      findDuplicates: (...a: unknown[]) => calls.find(...a) as unknown,
      getJobs: () => Promise.resolve([]),
    },
  };
});
vi.mock("@/hooks/useLiveFiles", () => ({ useLiveFiles: vi.fn() }));
vi.mock("@/hooks/useClusterDuplicates", () => ({
  useClusterDuplicates: (rows: VideoFile[]) => ({
    groups: rows.length ? [{ files: rows, keep_id: 1 }] : [],
    isComputing: false,
  }),
}));
vi.mock("@/components/VirtualizedGrid", () => ({
  VirtualizedGrid: <T,>({
    items,
    renderItem,
  }: {
    items: T[];
    renderItem: (i: T) => React.ReactNode;
  }) => (
    <div>
      {items.map((i, n) => (
        <div key={n}>{renderItem(i)}</div>
      ))}
    </div>
  ),
}));

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

import { ConfirmProvider } from "@/components/ConfirmProvider";
import { Duplicates } from "./Duplicates";

function row(id: number, rel_path: string): CatalogueRow {
  return {
    id,
    kind: "video",
    library_id: 10,
    rel_path,
    name: rel_path.split("/").pop() ?? rel_path,
    size: 10,
    codec: "h264",
    scanned: true,
    status: "done",
    has_thumbnail: false,
    has: [],
    missing: [],
  };
}

function renderPage(url: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ConfirmProvider>
        <MemoryRouter initialEntries={[url]}>
          <Duplicates />
        </MemoryRouter>
      </ConfirmProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  calls.heavy.mockReset();
  calls.find.mockReset();
  calls.heavy.mockResolvedValue([]);
  calls.find.mockResolvedValue({ job_id: 5, message: "ok" });
});
afterEach(cleanup);

describe("Duplicates on the shell", () => {
  it("offers each copy's actions on a button and asks for the hash values", async () => {
    localStorage.setItem("parallax-browse-scope:duplicates", "all");
    renderPage("/duplicates");
    expect(await screen.findAllByRole("button", { name: "More actions" })).toHaveLength(2);
    expect(calls.heavy).toHaveBeenCalledWith(1, "video", [
      "phash",
      "phash_frames",
      "byte_hash",
      "shared_audio",
    ]);
  });

  it("marks an Observatory favorite in its duplicate group", async () => {
    localStorage.setItem("parallax-browse-scope:duplicates", "all");
    renderPage("/duplicates");
    await screen.findAllByRole("button", { name: "More actions" });
    expect(screen.getAllByRole("img", { name: "Observatory favorite" })).toHaveLength(1);
  });

  it("extracts for the open folder and scope", async () => {
    localStorage.setItem("parallax-browse-scope:duplicates", "folder");
    renderPage("/duplicates?path=sub");
    await screen.findAllByRole("button", { name: "More actions" });
    const [extract] = screen.getAllByRole("button", { name: /^Extract/ });
    fireEvent.click(extract!);
    await waitFor(() => expect(calls.find).toHaveBeenCalled());
    const args = calls.find.mock.calls[0] as unknown[];
    expect(args[0]).toBe(10);
    expect(args[2]).toEqual({ folder: "sub", recurse: false });
  });
});
