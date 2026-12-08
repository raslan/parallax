// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import type { ImageFile } from "@/types/image";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    imageApi: {
      ...actual.imageApi,
      listImages: vi.fn(),
      quarantineBulk: vi.fn(),
      quarantineImage: vi.fn(),
    },
  };
});
vi.mock("@/hooks/useLiveClips", () => ({
  useLiveClips: vi.fn(() => ({ clips: {}, ready: true, settled: true })),
}));
vi.mock("@/hooks/useLiveFiles", () => ({ useLiveFiles: vi.fn() }));
// Like the real grid, builds only the first screenful of cards (thousands of them cost jsdom
// 10 s and more), and says how many items it was handed.
vi.mock("@/components/VirtualizedGrid", () => ({
  VirtualizedGrid: <T,>({
    items,
    renderItem,
  }: {
    items: T[];
    renderItem: (i: T) => React.ReactNode;
  }) => (
    <div data-testid="grid" data-count={items.length}>
      {items.slice(0, 20).map((i, n) => (
        <div key={n}>{renderItem(i)}</div>
      ))}
    </div>
  ),
}));
vi.mock("@/components/ImageThumbnail", () => ({ ImageThumbnail: () => <div /> }));

import { imageApi } from "@/lib/api";
import { useLiveClips } from "@/hooks/useLiveClips";
import { Images } from "./Images";
import { ConfirmProvider } from "@/components/ConfirmProvider";
import { liveClipNote } from "@/lib/liveClips";

const mockUseLiveClips = vi.mocked(useLiveClips);

function image(id: number, filename: string): ImageFile {
  return {
    id,
    library_id: 1,
    path: `/p/${filename}`,
    filename,
    extension: "jpg",
    size: 10,
    width: null,
    height: null,
    exif_date: null,
    exif_gps: null,
    exif_camera: null,
    file_mtime: null,
    status: "scanned",
    scan_error: null,
    scanned_at: null,
    created_at: "2026-01-01",
    has_thumbnail: false,
    detections: [],
  };
}

const wrap = (ui: React.ReactNode) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ConfirmProvider>{ui}</ConfirmProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);
// jsdom has no Element.scrollTo (VirtualizedGrid resets scroll on filter change).
Element.prototype.scrollTo = () => {};

afterEach(() => {
  cleanup();
  mockUseLiveClips.mockClear();
});

describe("Images page", () => {
  it("passes every loaded id to useLiveClips, whatever the search term", async () => {
    vi.mocked(imageApi.listImages).mockResolvedValue([image(1, "cat.jpg"), image(2, "dog.jpg")]);
    wrap(<Images />);
    await waitFor(() => expect(mockUseLiveClips).toHaveBeenLastCalledWith([1, 2]));
    fireEvent.change(screen.getByPlaceholderText("Search images…"), { target: { value: "cat" } });
    await screen.findByDisplayValue("cat");
    expect(mockUseLiveClips).toHaveBeenLastCalledWith([1, 2]);
    for (const [ids] of mockUseLiveClips.mock.calls) {
      expect(ids.length === 0 || ids.join() === "1,2").toBe(true);
    }
  });
});

describe("Images page: large libraries", () => {
  it("asks for the whole list, never a page of it, and shows every image", async () => {
    const many = Array.from({ length: 10_001 }, (_, i) => image(i + 1, `${i}.jpg`));
    vi.mocked(imageApi.listImages).mockResolvedValue(many);
    wrap(<Images />);
    await waitFor(() => expect(mockUseLiveClips.mock.lastCall?.[0]).toHaveLength(10_001));
    expect(vi.mocked(imageApi.listImages).mock.lastCall?.[0]).toEqual({
      sort_by: "filename",
      sort_dir: "asc",
    });
    expect(screen.getByTestId("grid").dataset.count).toBe("10001");
    expect(screen.queryByText(/Showing first/)).toBeNull();
  });
});

describe("Images page: quarantine and Live Photo clips", () => {
  const lookup = (clips: Record<number, { shared: boolean }>, ready = true) =>
    mockUseLiveClips.mockReturnValue({
      clips: Object.fromEntries(
        Object.entries(clips).map(([id, c]) => [id, { clip_name: "x.mov", clip_size: 1, ...c }]),
      ),
      ready,
      settled: true,
    });

  beforeEach(() => {
    mockUseLiveClips.mockReturnValue({ clips: {}, ready: true, settled: true });
    vi.mocked(imageApi.listImages).mockResolvedValue([image(1, "cat.jpg"), image(2, "dog.jpg")]);
    vi.mocked(imageApi.quarantineBulk).mockResolvedValue({} as never);
    vi.mocked(imageApi.quarantineImage).mockResolvedValue({} as never);
  });
  afterEach(() => vi.clearAllMocks());

  async function selectCatAndQuarantine() {
    wrap(<Images />);
    fireEvent.click(await screen.findByRole("button", { name: "Select" }));
    fireEvent.click(await screen.findByText("cat.jpg"));
    fireEvent.click(screen.getByRole("button", { name: "Quarantine" }));
  }

  it("asks with the clip note before a bulk quarantine, then quarantines on confirm", async () => {
    lookup({ 1: { shared: false } });
    await selectCatAndQuarantine();
    expect(await screen.findByText(new RegExp(liveClipNote(1)))).toBeDefined();
    expect(imageApi.quarantineBulk).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Quarantine$/, hidden: false }));
    await waitFor(() => expect(imageApi.quarantineBulk).toHaveBeenCalledWith([1]));
  });

  it("cancelling the ask quarantines nothing and keeps the selection", async () => {
    lookup({ 1: { shared: false } });
    await selectCatAndQuarantine();
    fireEvent.click(await screen.findByRole("button", { name: /Cancel/ }));
    await waitFor(() => expect(screen.queryByText(new RegExp(liveClipNote(1)))).toBeNull());
    expect(imageApi.quarantineBulk).not.toHaveBeenCalled();
    expect(screen.getByText(/1 selected/i)).toBeDefined();
  });

  async function asksWithoutAClipNote() {
    expect(await screen.findByText("Quarantine 1 image (10.0 B)?")).toBeDefined();
    expect(imageApi.quarantineBulk).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Quarantine$/, hidden: false }));
    await waitFor(() => expect(imageApi.quarantineBulk).toHaveBeenCalledWith([1]));
  }

  it("asks without a clip note when nothing selected is a Live Photo", async () => {
    lookup({ 2: { shared: false } });
    await selectCatAndQuarantine();
    await asksWithoutAClipNote();
  });

  it("leaves a shared clip out of the ask", async () => {
    lookup({ 1: { shared: true } });
    await selectCatAndQuarantine();
    await asksWithoutAClipNote();
  });

  it("names no clip while the lookup is not ready", async () => {
    lookup({}, false);
    await selectCatAndQuarantine();
    await asksWithoutAClipNote();
  });

  it("a tile's own Quarantine asks the same way", async () => {
    lookup({ 1: { shared: false } });
    wrap(<Images />);
    await screen.findByText("cat.jpg");
    fireEvent.click(screen.getAllByRole("button", { name: "Quarantine" })[0]!);
    expect(await screen.findByText(new RegExp(liveClipNote(1)))).toBeDefined();
    expect(imageApi.quarantineImage).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Quarantine$/, hidden: false }));
    await waitFor(() => expect(imageApi.quarantineImage).toHaveBeenCalledWith(1));
  });

  it("a tile's own Quarantine asks for a photo without a clip too", async () => {
    wrap(<Images />);
    await screen.findByText("cat.jpg");
    fireEvent.click(screen.getAllByRole("button", { name: "Quarantine" })[0]!);
    expect(await screen.findByText("Quarantine 1 image (10.0 B)?")).toBeDefined();
    expect(imageApi.quarantineImage).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Quarantine$/, hidden: false }));
    await waitFor(() => expect(imageApi.quarantineImage).toHaveBeenCalledWith(1));
  });
});
