// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import type { ImageFile } from "@/types/image";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    imageApi: { ...actual.imageApi, listImages: vi.fn() },
  };
});
vi.mock("@/hooks/useLiveClips", () => ({
  useLiveClips: vi.fn(() => ({ clips: {}, ready: true })),
}));
vi.mock("@/hooks/useLiveFiles", () => ({ useLiveFiles: vi.fn() }));

import { imageApi } from "@/lib/api";
import { useLiveClips } from "@/hooks/useLiveClips";
import { Images } from "./Images";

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
    vi.mocked(imageApi.listImages).mockResolvedValue({
      items: [image(1, "cat.jpg"), image(2, "dog.jpg")],
      total: 2,
      page: 1,
      page_size: 10000,
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <Images />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(mockUseLiveClips).toHaveBeenLastCalledWith([1, 2]));
    fireEvent.change(screen.getByPlaceholderText("Search images…"), { target: { value: "cat" } });
    await screen.findByDisplayValue("cat");
    expect(mockUseLiveClips).toHaveBeenLastCalledWith([1, 2]);
    for (const [ids] of mockUseLiveClips.mock.calls) {
      expect(ids.length === 0 || ids.join() === "1,2").toBe(true);
    }
  });
});
