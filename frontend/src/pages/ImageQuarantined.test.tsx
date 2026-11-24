// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ImageFile } from "@/types/image";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    imageApi: {
      ...actual.imageApi,
      listQuarantined: vi.fn(),
      listLibraries: vi.fn().mockResolvedValue([]),
      deleteBulk: vi.fn().mockResolvedValue(undefined),
      restoreBulk: vi.fn().mockResolvedValue(undefined),
      deleteImage: vi.fn().mockResolvedValue(undefined),
    },
  };
});
vi.mock("@/hooks/useLiveClips", () => ({
  useLiveClips: vi.fn(() => ({
    clips: { 1: { clip_name: "a.mov", clip_size: 5, shared: false } },
    ready: true,
  })),
}));

import { imageApi } from "@/lib/api";
import { MemoryRouter } from "react-router";
import { ConfirmProvider } from "@/components/ConfirmProvider";
import { ImageQuarantined } from "./ImageQuarantined";

const img: ImageFile = {
  id: 1,
  library_id: 1,
  path: "/p/a.jpg",
  filename: "a.jpg",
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

afterEach(cleanup);

function renderPage() {
  vi.mocked(imageApi.listQuarantined).mockResolvedValue({
    items: [img],
    total: 1,
    page: 1,
    page_size: 10000,
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ConfirmProvider>
        <MemoryRouter>
          <ImageQuarantined />
        </MemoryRouter>
      </ConfirmProvider>
    </QueryClientProvider>,
  );
}

const NOTE = "1 of these is a Live Photo; its clip goes with it.";

describe("ImageQuarantined confirm dialogs", () => {
  it("shows the LIVE badge and the clip note on Delete image", async () => {
    renderPage();
    await screen.findByText("LIVE");
    fireEvent.click(screen.getByLabelText("Permanently delete image"));
    expect(await screen.findByText(new RegExp(NOTE))).toBeTruthy();
  });

  it("carries the clip note on Restore all", async () => {
    renderPage();
    fireEvent.click(await screen.findByText("Restore all"));
    expect(await screen.findByText(new RegExp(NOTE))).toBeTruthy();
  });

  it("carries the clip note on Delete all", async () => {
    renderPage();
    fireEvent.click(await screen.findByText("Delete all"));
    expect(await screen.findByText(new RegExp(NOTE))).toBeTruthy();
  });
});
