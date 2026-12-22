// @vitest-environment jsdom
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { api, observatoryApi, qk } from "@/lib/api";
import { useShellVideoFiles } from "./useShellFiles";

vi.mock("@/lib/api", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/api")>()),
  api: { getLibraryFolders: vi.fn(), getLibraries: vi.fn(), getCatalogue: vi.fn() },
  observatoryApi: { data: vi.fn() },
}));

const row = (id: number, rel_path: string, disk_rel_path?: string) => ({
  id,
  kind: "video" as const,
  library_id: 5,
  rel_path,
  disk_rel_path,
  name: rel_path,
  has_thumbnail: false,
  has: [],
  missing: [],
});

const starred = (...paths: string[]) => ({
  favorites: paths.map((path) => ({ path, createdAt: "" })),
  aliases: [],
  covers: [],
});

beforeEach(() => {
  vi.mocked(api.getLibraryFolders).mockResolvedValue([
    {
      id: 1,
      name: "Movies",
      path: "/mnt/m",
      libraries: [{ kind: "video", id: 5 }],
      removed_kinds: [],
      obs_media_start: null,
      obs_audio_start: null,
    },
  ]);
  vi.mocked(api.getLibraries).mockResolvedValue([{ id: 5, path: "/mnt/m" }] as never);
  vi.mocked(api.getCatalogue).mockResolvedValue([
    row(1, "caf\u00e9.mp4", "cafe\u0301.mp4"),
    row(2, "b.mp4"),
  ]);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const client = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });

function render(qc = client()) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </MemoryRouter>
  );
  return renderHook(() => useShellVideoFiles("t"), { wrapper });
}

describe("useShellFiles favorites", () => {
  it("holds the files back until the favorites arrive", async () => {
    let arrive: (v: ReturnType<typeof starred>) => void = () => {};
    vi.mocked(observatoryApi.data).mockReturnValue(new Promise((r) => (arrive = r)));
    const { result } = render();

    await waitFor(() => expect(result.current.view?.files).toHaveLength(2));
    expect(result.current.files).toBeUndefined();

    arrive(starred());
    await waitFor(() => expect(result.current.files).toHaveLength(2));
  });

  it("does not trust cached favorites before they are read again", async () => {
    const qc = client();
    qc.setQueryData(qk.observatory.data(1), starred());
    vi.mocked(observatoryApi.data).mockReturnValue(new Promise(() => {}));
    const { result } = render(qc);

    await waitFor(() => expect(result.current.view?.files).toHaveLength(2));
    expect(result.current.files).toBeUndefined();
  });

  it("stars a row by its catalogue path, not its on-disk spelling", async () => {
    vi.mocked(observatoryApi.data).mockResolvedValue(starred("caf\u00e9.mp4"));
    const { result } = render();

    await waitFor(() => expect(result.current.files).toHaveLength(2));
    expect(result.current.files?.map((f) => f.favorite)).toEqual([true, false]);
    expect(observatoryApi.data).toHaveBeenCalledWith(1);
  });

  it("reports a failed favorites read as the shell's error, with no files", async () => {
    vi.mocked(observatoryApi.data).mockRejectedValue(new Error("no stars"));
    const { result } = render();

    await waitFor(() => expect(result.current.shell.favoritesError).toBeTruthy());
    expect(result.current.files).toBeUndefined();
  });
});
