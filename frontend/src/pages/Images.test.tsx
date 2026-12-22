// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import type { CatalogueRow } from "@/types/catalogue";

const calls = vi.hoisted(() => ({
  catalogue: vi.fn(),
  remove: vi.fn(),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    observatoryApi: {
      matchFavorites: () => Promise.resolve({ favorites: [] }),
      data: () =>
        Promise.resolve({
          favorites: [{ path: "dog.jpg", createdAt: "" }],
          aliases: [],
          covers: [],
        }),
    },
    api: {
      ...actual.api,
      getLibraryFolders: () =>
        Promise.resolve([
          { id: 1, name: "Photos", path: "/media/photos", libraries: [{ kind: "image", id: 7 }] },
        ]),
      getCatalogue: (...a: unknown[]) => calls.catalogue(...a) as unknown,
    },
    imageApi: {
      ...actual.imageApi,
      listLibraries: () =>
        Promise.resolve([{ id: 7, name: "Photos", path: "/media/photos", image_count: 2 }]),
      deleteFiles: (...a: unknown[]) => calls.remove(...a) as unknown,
    },
  };
});
vi.mock("@/hooks/useLiveClips", () => ({
  useLiveClips: vi.fn(() => ({ clips: {}, ready: true, settled: true })),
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
vi.mock("@/components/ImageThumbnail", () => ({
  ImageThumbnail: ({ live }: { live?: boolean }) => <div>{live ? "LIVE" : ""}</div>,
}));

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);
Element.prototype.scrollIntoView = () => {};

import { useLiveClips } from "@/hooks/useLiveClips";
import { ConfirmProvider } from "@/components/ConfirmProvider";
import { liveClipNote } from "@/lib/liveClips";
import { Images } from "./Images";

const mockUseLiveClips = vi.mocked(useLiveClips);

const row = (id: number, name: string, extra: Partial<CatalogueRow> = {}): CatalogueRow => ({
  id,
  kind: "image",
  library_id: 7,
  rel_path: name,
  name,
  size: 10,
  status: "scanned",
  has_thumbnail: false,
  has: ["phash"],
  missing: ["detections"],
  ...extra,
});

function renderPage(url = "/images?lib=1") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ConfirmProvider>
        <MemoryRouter initialEntries={[url]}>
          <Images />
        </MemoryRouter>
      </ConfirmProvider>
    </QueryClientProvider>,
  );
}

const lookup = (clips: Record<number, { shared: boolean }>, ready = true) =>
  mockUseLiveClips.mockReturnValue({
    clips: Object.fromEntries(
      Object.entries(clips).map(([id, c]) => [id, { clip_name: "x.mov", clip_size: 1, ...c }]),
    ),
    ready,
    settled: true,
  });

beforeEach(() => {
  localStorage.clear();
  lookup({});
  calls.catalogue.mockReset();
  calls.remove.mockReset();
  calls.remove.mockResolvedValue({ moved: 1 });
  calls.catalogue.mockResolvedValue([
    row(1, "cat.jpg", { live_clip: "cat.mov" }),
    row(2, "dog.jpg"),
  ]);
});
afterEach(() => {
  cleanup();
  mockUseLiveClips.mockClear();
});

async function deleteCat() {
  renderPage();
  fireEvent.click(await screen.findByRole("button", { name: "Select cat.jpg" }));
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
}

const confirmMove = () =>
  fireEvent.click(screen.getByRole("button", { name: /^Move$/, hidden: false }));

describe("Images page", () => {
  it("marks an Observatory favorite on its card", async () => {
    renderPage();
    await screen.findByText("dog.jpg");
    expect(screen.getAllByRole("img", { name: "Observatory favorite" })).toHaveLength(1);
  });

  it("badges Live Photos and looks up only their clips", async () => {
    renderPage();
    await screen.findByText("cat.jpg");
    expect(screen.getAllByText("LIVE")).toHaveLength(1);
    expect(mockUseLiveClips).toHaveBeenLastCalledWith([1]);
  });

  it("offers a measurement only once an added filter needs it", async () => {
    calls.catalogue.mockResolvedValue([row(1, "cat.jpg", { missing: ["phash", "detections"] })]);
    renderPage();
    await screen.findByText("cat.jpg");
    expect(screen.queryByText(/lacks/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /View & Filter/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Add filter" }));
    fireEvent.click(await screen.findByText("No detections at all"));

    expect(await screen.findByText(/1 file lacks content detections/)).toBeDefined();
    expect(screen.queryByText(/visual fingerprint/)).toBeNull();
  });

  it("asks with the clip note, then deletes and drops the row at once", async () => {
    lookup({ 1: { shared: false } });
    await deleteCat();
    expect(await screen.findByText(new RegExp(liveClipNote(1)))).toBeDefined();
    expect(calls.remove).not.toHaveBeenCalled();
    calls.catalogue.mockReturnValue(new Promise(() => {}));
    confirmMove();
    await waitFor(() => expect(screen.queryByText("cat.jpg")).toBeNull());
    expect(calls.remove).toHaveBeenCalledWith([1]);
    expect(screen.getByText("dog.jpg")).toBeDefined();
  });

  it("cancelling the ask deletes nothing and keeps the selection", async () => {
    await deleteCat();
    fireEvent.click(await screen.findByRole("button", { name: /Cancel/ }));
    await waitFor(() => expect(screen.queryByText(/Move 1 image/)).toBeNull());
    expect(calls.remove).not.toHaveBeenCalled();
    expect(screen.getByText(/1 selected/i)).toBeDefined();
  });

  it.each([
    ["a shared clip", { 1: { shared: true } }, true],
    ["a lookup that is not ready", {}, false],
  ])("names no clip for %s", async (_name, clips, ready) => {
    lookup(clips, ready);
    await deleteCat();
    expect(
      await screen.findByText("Move 1 image (10.0 B) to _originals/ and remove from library?"),
    ).toBeDefined();
  });
});
