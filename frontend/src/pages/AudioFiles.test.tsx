// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import type { CatalogueRow } from "@/types/catalogue";

const calls = vi.hoisted(() => ({ catalogue: vi.fn(), del: vi.fn() }));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    observatoryApi: {
      matchFavorites: () => Promise.resolve({ favorites: [] }),
      data: () =>
        Promise.resolve({
          favorites: [{ path: "top.mp3", createdAt: "" }],
          aliases: [],
          covers: [],
        }),
    },
    api: {
      ...actual.api,
      getLibraryFolders: () =>
        Promise.resolve([
          { id: 1, name: "Talks", path: "/media/talks", libraries: [{ kind: "audio", id: 10 }] },
        ]),
      getCatalogue: (...a: unknown[]) => calls.catalogue(...a) as unknown,
    },
    audioLibrariesApi: {
      ...actual.audioLibrariesApi,
      listLibraries: () =>
        Promise.resolve([{ id: 10, name: "Talks", path: "/media/talks", file_count: 2 }]),
    },
    audioFilesApi: {
      ...actual.audioFilesApi,
      deleteFiles: (...a: unknown[]) => calls.del(...a) as unknown,
    },
  };
});
vi.mock("@/hooks/useLiveFiles", () => ({ useLiveFiles: () => {} }));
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

import { AudioFiles } from "./AudioFiles";
import { ConfirmProvider } from "@/components/ConfirmProvider";

const row = (id: number, rel_path: string): CatalogueRow => ({
  id,
  kind: "audio",
  library_id: 10,
  rel_path,
  name: rel_path.split("/").pop() ?? rel_path,
  size: 100,
  has_thumbnail: false,
  has: [],
  missing: [],
});

function renderPage(url: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ConfirmProvider>
        <MemoryRouter initialEntries={[url]}>
          <AudioFiles />
        </MemoryRouter>
      </ConfirmProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  calls.catalogue.mockReset();
  calls.del.mockReset();
  calls.del.mockResolvedValue(undefined);
  calls.catalogue.mockResolvedValue([row(1, "top.mp3"), row(2, "sub/deep.mp3")]);
});
afterEach(cleanup);

describe("Audio Files", () => {
  it("marks an Observatory favorite on its row", async () => {
    renderPage("/audio-files");
    await screen.findByText("top.mp3");
    expect(screen.getAllByRole("img", { name: "Observatory favorite" })).toHaveLength(1);
  });

  it("opens the only audio library on its own folder's files, with folders as rows", async () => {
    renderPage("/audio-files");
    expect(await screen.findByText("top.mp3")).toBeTruthy();
    expect(screen.queryByText("deep.mp3")).toBeNull();
    expect(screen.getByRole("link", { name: /sub/ })).toBeTruthy();
    expect(calls.catalogue).toHaveBeenCalledWith(1, "audio");
  });

  it("moves the picked files to originals in one call for their library", async () => {
    renderPage("/audio-files");
    fireEvent.click(await screen.findByText("top.mp3"));
    fireEvent.click(screen.getByRole("button", { name: /^Delete$/ }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Move" }));
    await waitFor(() => expect(calls.del).toHaveBeenCalledWith(10, [1]));
  });
});
