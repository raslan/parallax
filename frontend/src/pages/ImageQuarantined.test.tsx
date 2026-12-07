// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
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
      restoreBulk: vi.fn().mockResolvedValue({ restored: 1, skipped: 0 }),
      restoreImage: vi.fn().mockResolvedValue({ message: "Restored" }),
      deleteImage: vi.fn().mockResolvedValue(undefined),
    },
  };
});
vi.mock("sonner", () => ({ toast: { error: vi.fn(), warning: vi.fn() } }));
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
import { stubLayout } from "@/test-layout";

beforeAll(() => stubLayout());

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
  vi.mocked(imageApi.listQuarantined).mockResolvedValue([img]);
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

  it("asks before restoring one image and says a processed copy is replaced", async () => {
    renderPage();
    fireEvent.click(await screen.findByLabelText("Restore image"));
    expect(await screen.findByText("Restore image?")).toBeTruthy();
    expect(screen.getByText(/processed copy of it in the library/)).toBeTruthy();
    expect(imageApi.restoreImage).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    await waitFor(() => expect(imageApi.restoreImage).toHaveBeenCalledWith(1));
  });

  it("shows the server's message when a restore fails", async () => {
    vi.mocked(imageApi.restoreImage).mockRejectedValueOnce(
      new Error('409: {"detail":"A file named a.jpg already exists at the original location"}'),
    );
    renderPage();
    fireEvent.click(await screen.findByLabelText("Restore image"));
    fireEvent.click(await screen.findByRole("button", { name: "Restore" }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "A file named a.jpg already exists at the original location",
      ),
    );
  });

  it("says how many were skipped after Restore all", async () => {
    vi.mocked(imageApi.restoreBulk).mockResolvedValueOnce({ restored: 0, skipped: 2 });
    renderPage();
    fireEvent.click(await screen.findByText("Restore all"));
    expect(await screen.findByText(/processed copy of it in the library/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Restore all" }).at(-1)!);
    await waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining("2 images were not")),
    );
  });

  it("carries the clip note on Delete all", async () => {
    renderPage();
    fireEvent.click(await screen.findByText("Delete all"));
    expect(await screen.findByText(new RegExp(NOTE))).toBeTruthy();
  });
});
