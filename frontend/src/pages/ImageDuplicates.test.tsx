// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { ConfirmProvider } from "@/components/ConfirmProvider";
import { useLiveClips } from "@/hooks/useLiveClips";
import { liveClipNote } from "@/lib/liveClips";
import { ImageDuplicates } from "./ImageDuplicates";

const images = vi.hoisted(() =>
  [1, 2].map((id) => ({
    id,
    filename: `${id}.jpg`,
    path: `/photos/${id}.jpg`,
    extension: ".jpg",
    size: 10,
    width: 10,
    height: 10,
    scanned_at: null,
  })),
);

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    imageApi: {
      ...actual.imageApi,
      duplicates: vi.fn().mockResolvedValue([[1, 2]]),
      listImages: vi.fn().mockResolvedValue({ items: images, total: 2 }),
    },
  };
});

vi.mock("@/hooks/useLiveFiles", () => ({ useLiveFiles: vi.fn() }));
vi.mock("@/hooks/useLiveClips", () => ({
  useLiveClips: vi.fn(() => ({ clips: {}, ready: true, settled: true })),
}));

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

afterEach(cleanup);

describe("ImageDuplicates quarantine", () => {
  it("says a Live Photo's clip goes with it", async () => {
    // Both copies have a clip, so the note holds whichever one is suggested to keep.
    const clip = { clip_name: "clip.mov", clip_size: 1, shared: false };
    vi.mocked(useLiveClips).mockReturnValue({
      clips: { 1: clip, 2: clip },
      ready: true,
      settled: true,
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ConfirmProvider>
          <MemoryRouter>
            <ImageDuplicates />
          </MemoryRouter>
        </ConfirmProvider>
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Quarantine 1 Selected" }));
    expect(await screen.findByText(new RegExp(liveClipNote(1)))).toBeTruthy();
    expect(useLiveClips).toHaveBeenLastCalledWith([1, 2]);
  });
});
