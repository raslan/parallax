// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { VideoFile } from "@/types/file";

const files = vi.hoisted(() =>
  [1, 2].map((id) => ({
    id,
    library_id: 1,
    path: `/m/${id}.mkv`,
    filename: `${id}.mkv`,
    size: 10,
    duration: 60,
    codec_name: "h264",
    video_bitrate: null,
    scanned_at: null,
  })),
);

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      getLibraries: vi.fn().mockResolvedValue([{ id: 1, name: "Videos", path: "/m" }]),
      getJobs: vi.fn().mockResolvedValue([]),
      getDuplicateFiles: vi.fn().mockResolvedValue(files),
    },
  };
});
vi.mock("@/hooks/useLiveFiles", () => ({ useLiveFiles: vi.fn() }));
// No Web Worker in jsdom, and nothing to measure for a virtualised list.
vi.mock("@/hooks/useClusterDuplicates", () => ({
  useClusterDuplicates: (rows: VideoFile[]) => ({
    groups: rows.length ? [{ files: rows, keep_id: 1 }] : [],
    isComputing: false,
  }),
}));
vi.mock("@/components/PageGrid", () => ({
  PageGrid: <T,>({ items, renderItem }: { items: T[]; renderItem: (item: T) => unknown }) =>
    items.map((item) => renderItem(item) as React.ReactNode),
}));

import { MemoryRouter } from "react-router";
import { ConfirmProvider } from "@/components/ConfirmProvider";
import { Duplicates } from "./Duplicates";

afterEach(cleanup);

describe("Duplicates copy card", () => {
  // A long press raises no context menu on an iPhone, so the card needs a button for its actions.
  it("offers each copy's actions on a button", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ConfirmProvider>
          <MemoryRouter>
            <Duplicates />
          </MemoryRouter>
        </ConfirmProvider>
      </QueryClientProvider>,
    );
    expect(await screen.findAllByRole("button", { name: "More actions" })).toHaveLength(2);
  });
});
