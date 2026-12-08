// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const images = vi.hoisted(() =>
  [1, 2].map((id) => ({
    id,
    filename: `${id}.jpg`,
    size: 10,
    scanned_at: null,
    detections: [{ id, label: "FEET_EXPOSED", confidence: 0.81 }],
  })),
);

const device = vi.hoisted(() => ({ hoverless: false }));
vi.mock("@/hooks/useMediaQuery", () => ({
  useMediaQuery: (q: string) => q === "(hover: none)" && device.hoverless,
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    imageApi: {
      ...actual.imageApi,
      listImages: vi.fn().mockResolvedValue(images),
      quarantineBulk: vi.fn().mockResolvedValue({}),
    },
  };
});

vi.mock("@/hooks/useLiveClips", () => ({
  useLiveClips: vi.fn(() => ({ clips: {}, ready: true, settled: true })),
}));

import { MemoryRouter } from "react-router";
import { useLiveClips } from "@/hooks/useLiveClips";
import { liveClipNote } from "@/lib/liveClips";
import { ContentReview } from "./ContentReview";
import { ConfirmProvider } from "@/components/ConfirmProvider";
import { imageApi } from "@/lib/api";
import { stubLayout } from "@/test-layout";

beforeAll(() => stubLayout());
afterEach(cleanup);

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ConfirmProvider>
        <MemoryRouter>
          <ContentReview />
        </MemoryRouter>
      </ConfirmProvider>
    </QueryClientProvider>,
  );
}

describe("ContentReview quarantine", () => {
  it("says a Live Photo's clip goes with it", async () => {
    vi.mocked(useLiveClips).mockReturnValue({
      clips: { 1: { clip_name: "1.mov", clip_size: 1, shared: false } },
      ready: true,
      settled: true,
    });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "All" }));
    fireEvent.click(screen.getByRole("button", { name: "Quarantine 2" }));
    expect(await screen.findByText(new RegExp(liveClipNote(1)))).toBeTruthy();
    vi.mocked(useLiveClips).mockReturnValue({ clips: {}, ready: true, settled: true });
  });

  it("quarantines only after a confirm", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "All" }));
    fireEvent.click(screen.getByRole("button", { name: "Quarantine 2" }));
    expect(await screen.findByText("Quarantine 2 images (20.0 B)?")).toBeTruthy();
    expect(imageApi.quarantineBulk).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Quarantine" }));
    await waitFor(() => expect(imageApi.quarantineBulk).toHaveBeenCalledWith([1, 2]));
  });
});

describe("ContentReview errors", () => {
  const failure = () => new Error('500: {"detail":"Disk fault"}');

  it("shows only the server's message when the images cannot load", async () => {
    vi.mocked(imageApi.listImages).mockRejectedValueOnce(failure());
    renderPage();
    expect(await screen.findByText("Disk fault")).toBeTruthy();
  });

  it("shows only the server's message when quarantine fails", async () => {
    vi.mocked(imageApi.quarantineBulk).mockRejectedValueOnce(failure());
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "All" }));
    fireEvent.click(screen.getByRole("button", { name: "Quarantine 2" }));
    fireEvent.click(await screen.findByRole("button", { name: "Quarantine" }));
    expect(await screen.findByText("Disk fault")).toBeTruthy();
  });
});

describe("ContentReview selection", () => {
  it("selects all and none with the toolbar's links, quarantine shown only with a selection", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "All" }));
    expect(screen.getByRole("button", { name: "Quarantine 2" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "None" }));
    expect(screen.queryByRole("button", { name: /^Quarantine/ })).toBeNull();
  });
});

describe("ContentReview large result sets", () => {
  const many = Array.from({ length: 10_001 }, (_, i) => ({
    ...images[0]!,
    id: i + 1,
    filename: `${i + 1}.jpg`,
    detections: [],
  }));

  it("counts and selects every image but draws only the tiles near the view", async () => {
    vi.mocked(imageApi.listImages).mockResolvedValueOnce(many as never);
    renderPage();
    expect(await screen.findByText("10001 results")).toBeTruthy();
    expect(imageApi.listImages).toHaveBeenLastCalledWith({});
    const drawn = screen.getAllByRole("img").length;
    expect(drawn).toBeGreaterThan(0);
    expect(drawn).toBeLessThan(100);
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    expect(screen.getByRole("button", { name: "Quarantine 10001" })).toBeTruthy();
  }, 30_000);
});

describe("ContentReview detections without hover", () => {
  it("lists them in the viewer the tile opens, since the count badge cannot be hovered", async () => {
    device.hoverless = true;
    renderPage();
    fireEvent.click(await screen.findByAltText("1.jpg"));
    expect(screen.getByText("feet exposed 81%")).toBeTruthy();
  });

  it("leaves the viewer as it was with a mouse", async () => {
    device.hoverless = false;
    renderPage();
    fireEvent.click(await screen.findByAltText("1.jpg"));
    expect(screen.queryByText("feet exposed 81%")).toBeNull();
  });
});
