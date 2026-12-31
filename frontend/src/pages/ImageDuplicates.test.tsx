// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { ConfirmProvider } from "@/components/ConfirmProvider";
import { useLiveClips } from "@/hooks/useLiveClips";
import { liveClipNote } from "@/lib/liveClips";
import { ImageDuplicates } from "./ImageDuplicates";

const calls = vi.hoisted(() => ({
  extract: vi.fn(),
  catalogue: vi.fn(),
  busy: new Set<number>(),
}));

const row = (id: number, name: string, width: number) => ({
  id,
  kind: "image",
  library_id: 7,
  rel_path: name,
  name,
  size: 10,
  taken_at: null,
  width,
  height: width,
  status: "scanned",
  live_clip: "clip.mov",
  has_thumbnail: false,
  has: ["phash"],
  missing: [],
});

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    observatoryApi: {
      data: () => Promise.resolve({ favorites: [], aliases: [], covers: [] }),
      matchFavorites: () => Promise.resolve({ favorites: [] }),
    },
    api: {
      ...actual.api,
      getLibraryFolders: () =>
        Promise.resolve([
          { id: 1, name: "Photos", path: "/photos", libraries: [{ kind: "image", id: 7 }] },
        ]),
      getCatalogue: (...a: unknown[]) => calls.catalogue(...a) as unknown,
      getCatalogueHeavy: () =>
        Promise.resolve([
          { id: 1, phash: "5" },
          { id: 2, phash: "5" },
        ]),
      getJobs: () => Promise.resolve([]),
    },
    imageApi: {
      ...actual.imageApi,
      listLibraries: () => Promise.resolve([{ id: 7, name: "Photos", path: "/photos" }]),
      extractPhash: (...a: unknown[]) => calls.extract(...a) as unknown,
    },
  };
});

vi.mock("@/hooks/useBusyIds", () => ({ useBusyIds: () => calls.busy }));
vi.mock("@/hooks/useFileJob", () => ({
  useFileJob: (_kind: string, id: number) =>
    calls.busy.has(id) ? { phase: "queued", before: { size: 10, codec: null } } : undefined,
}));
vi.mock("@/hooks/useMediaQuery", () => ({ useMediaQuery: (q: string) => q.includes("min-width") }));
vi.mock("@/components/ImageViewerModal", () => ({
  ImageViewerModal: ({ img }: { img: { filename: string } }) => <div>Viewing {img.filename}</div>,
}));
vi.mock("@/hooks/useLiveFiles", () => ({ useLiveFiles: vi.fn() }));
vi.mock("@/hooks/useLiveClips", () => ({
  useLiveClips: vi.fn(() => ({ clips: {}, ready: true, settled: true })),
}));
// jsdom has no workers: the same function runs inline.
vi.mock("@/hooks/useClusterImages", async () => {
  const { clusterImages } = await import("@/lib/clusterImages");
  return {
    useClusterImages: (...[files, criteria]: Parameters<typeof clusterImages>) => ({
      groups: clusterImages(files, criteria),
      groupedBy: criteria,
      isComputing: false,
    }),
  };
});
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
vi.mock("@/components/ImageThumbnail", () => ({ ImageThumbnail: () => <div /> }));

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

beforeEach(() => {
  calls.busy = new Set();
  calls.catalogue.mockResolvedValue([row(1, "small.jpg", 10), row(2, "big.jpg", 20)]);
  calls.extract.mockResolvedValue({ job_id: 3, missing: 0 });
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ConfirmProvider>
        <MemoryRouter initialEntries={["/image-duplicates?lib=1"]}>
          <ImageDuplicates />
        </MemoryRouter>
      </ConfirmProvider>
    </QueryClientProvider>,
  );
}

describe("ImageDuplicates", () => {
  it("groups the copies and pre-selects all but the one to keep", async () => {
    renderPage();
    const box = await screen.findByRole("checkbox", { name: "Select small.jpg" });
    expect(box.getAttribute("aria-checked")).toBe("true");
    expect(
      screen.getByRole("checkbox", { name: "Select big.jpg" }).getAttribute("aria-checked"),
    ).toBe("false");
  });

  it("says a Live Photo's clip goes with it", async () => {
    const clip = { clip_name: "clip.mov", clip_size: 1, shared: false };
    vi.mocked(useLiveClips).mockReturnValue({
      clips: { 1: clip, 2: clip },
      ready: true,
      settled: true,
    });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Delete 1" }));
    expect(await screen.findByText(new RegExp(liveClipNote(1)))).toBeTruthy();
  });

  it("remembers the criteria and picks nothing once there are none", async () => {
    renderPage();
    await screen.findByRole("checkbox", { name: "Select small.jpg" });
    fireEvent.click(screen.getByRole("button", { name: "Remove Visual (pHash)" }));
    const box = await screen.findByRole("checkbox", { name: "Select small.jpg" });
    await waitFor(() => expect(box.getAttribute("aria-checked")).toBe("false"));
    expect(localStorage.getItem("parallax-image-dup-criteria")).toContain('"use_phash":false');
  });

  it("extracts fingerprints for the open folder and scope only", async () => {
    renderPage();
    const button = await screen.findByRole("button", { name: "Extract" });
    await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
    fireEvent.click(button);
    await waitFor(() =>
      expect(calls.extract).toHaveBeenCalledWith(7, { folder: "", recurse: false }),
    );
  });

  it("opens a picture on click and ticks nothing", async () => {
    renderPage();
    const box = await screen.findByRole("checkbox", { name: "Select small.jpg" });
    fireEvent.click(screen.getByRole("button", { name: "View small.jpg" }));
    expect(await screen.findByText("Viewing small.jpg")).toBeTruthy();
    expect(box.getAttribute("aria-checked")).toBe("true");
  });

  it("never ticks a file a job holds", async () => {
    calls.busy = new Set([1]);
    renderPage();
    await screen.findByRole("checkbox", { name: "Select big.jpg" });
    expect(screen.queryByRole("checkbox", { name: "Select small.jpg" })).toBeNull();
    expect(screen.getByText("Queued")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Delete" }).hasAttribute("disabled")).toBe(true);
  });
});
