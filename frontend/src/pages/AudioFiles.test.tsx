// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { followJobs } from "@/lib/jobFilesStore";
import type { CatalogueRow } from "@/types/catalogue";
import type { Job } from "@/types/job";
import type { JobFiles } from "@/types/jobFile";

const calls = vi.hoisted(() => ({ catalogue: vi.fn(), del: vi.fn(), desktop: false }));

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
vi.mock("@/hooks/useMediaQuery", () => ({
  useMediaQuery: (q: string) => calls.desktop && q.includes("min-width"),
}));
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

/** A waiting job takes the file, as the header's jobs feed reports it. */
async function holdByJob(kind: JobFiles["kind"], id: number, path: string) {
  const job = { id: 5, type: "compress", status: "pending", processed_files: 0 } as Job;
  const file = {
    id,
    path,
    state: "queued" as const,
    size: 100,
    codec: null,
    result_path: null,
    result_size: null,
    error: null,
  };
  act(() =>
    followJobs(
      [job],
      () => Promise.resolve({ kind, files: [file] }),
      () => {},
    ),
  );
  expect(await screen.findByText("Queued")).toBeTruthy();
}

beforeEach(() => {
  localStorage.clear();
  calls.desktop = false;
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
    fireEvent.click(await screen.findByRole("checkbox", { name: "Select top.mp3" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete 1 file" }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Move" }));
    await waitFor(() => expect(calls.del).toHaveBeenCalledWith(10, [1]));
  });

  it("opens a file on click, and selects it only while selecting", async () => {
    renderPage("/audio-files");
    fireEvent.click(await screen.findByText("top.mp3"));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Selection" })).toBeNull();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    fireEvent.click(screen.getByText("top.mp3"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Delete 1 file" })).toBeTruthy();
  });

  it("deletes one file from its menu while another is picked", async () => {
    localStorage.setItem("parallax-browse-scope:audio", "all");
    renderPage("/audio-files");
    fireEvent.click(await screen.findByRole("checkbox", { name: "Select deep.mp3" }));
    fireEvent.contextMenu(screen.getByText("top.mp3"));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    fireEvent.click(await screen.findByRole("button", { name: "Move" }));
    await waitFor(() => expect(calls.del).toHaveBeenCalledWith(10, [1]));
    expect(screen.getByText(/1 selected/)).toBeTruthy();
  });

  it("has a disabled Delete and no Options, on a phone only while selecting", async () => {
    renderPage("/audio-files");
    await screen.findByText("top.mp3");
    expect(screen.queryByRole("group", { name: "Actions" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    expect(screen.getByRole("button", { name: "Delete" })).toHaveProperty("disabled", true);
    expect(screen.queryByRole("button", { name: /Options/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Smart select" })).toBeTruthy();
  });

  it("cannot pick a file a job holds", async () => {
    renderPage("/audio-files");
    await screen.findByText("top.mp3");
    await holdByJob("audio", 1, "/media/talks/top.mp3");
    expect(screen.queryByRole("checkbox", { name: "Select top.mp3" })).toBeNull();
  });
});
