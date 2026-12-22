// @vitest-environment jsdom
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useVideoFiles } from "./useVideoFiles";

vi.mock("@/lib/api", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/api")>()),
  api: { getLibraryFolders: vi.fn(), getLibraries: vi.fn(), getCatalogue: vi.fn() },
  observatoryApi: { data: () => Promise.resolve({ favorites: [], aliases: [], covers: [] }) },
}));

afterEach(cleanup);

describe("useVideoFiles", () => {
  it("roots each path at the library's own path, not the folder's", async () => {
    vi.mocked(api.getLibraryFolders).mockResolvedValue([
      {
        id: 1,
        name: "Movies",
        path: "/mnt/link",
        libraries: [{ kind: "video", id: 5 }],
        removed_kinds: [],
        obs_media_start: null,
        obs_audio_start: null,
      },
    ]);
    vi.mocked(api.getLibraries).mockResolvedValue([
      { id: 5, name: "Movies", path: "/mnt/real", file_count: 1 },
    ] as never);
    vi.mocked(api.getCatalogue).mockResolvedValue([
      {
        id: 1,
        kind: "video",
        library_id: 5,
        rel_path: "a.mp4",
        name: "a.mp4",
        has_thumbnail: false,
        has: [],
        missing: [],
      },
    ]);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <MemoryRouter>
        <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
      </MemoryRouter>
    );

    const { result } = renderHook(
      () => useVideoFiles("video-files", "", "filename", "asc", () => true),
      {
        wrapper,
      },
    );

    await waitFor(() => expect(result.current.items).toHaveLength(1));
    expect(result.current.items[0]?.path).toBe("/mnt/real/a.mp4");
  });
});
