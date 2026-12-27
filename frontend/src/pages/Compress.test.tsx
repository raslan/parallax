// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import type { CatalogueRow } from "@/types/catalogue";

const calls = vi.hoisted(() => ({
  catalogue: vi.fn(),
  heavy: vi.fn(),
  preview: vi.fn(),
  start: vi.fn(),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    observatoryApi: { data: () => Promise.resolve({ favorites: [], aliases: [], covers: [] }) },
    api: {
      ...actual.api,
      getLibraryFolders: () =>
        Promise.resolve([
          { id: 1, name: "Movies", path: "/media/movies", libraries: [{ kind: "video", id: 10 }] },
        ]),
      getLibraries: () =>
        Promise.resolve([{ id: 10, name: "Movies", path: "/media/movies", file_count: 2 }]),
      getCatalogue: (...a: unknown[]) => calls.catalogue(...a) as unknown,
      getCatalogueHeavy: (...a: unknown[]) => calls.heavy(...a) as unknown,
      getJobs: () => Promise.resolve([]),
    },
    compressApi: {
      codecs: () => Promise.resolve([]),
      resolutions: () => Promise.resolve([]),
      audioOptions: () => Promise.resolve(undefined),
      encoderFamilies: () => Promise.resolve({}),
      combinePreview: (ids: number[]) => calls.preview(ids) as unknown,
      start: (body: unknown) => calls.start(body) as unknown,
    },
  };
});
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

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

import { Compress } from "./Compress";

const row = (id: number, rel_path: string): CatalogueRow => ({
  id,
  kind: "video",
  library_id: 10,
  rel_path,
  name: rel_path.split("/").pop() ?? rel_path,
  size: 100,
  codec: "h264",
  scanned: true,
  status: "done",
  has_thumbnail: false,
  has: [],
  missing: [],
});

function renderPage(url: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <Compress />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  calls.catalogue.mockReset();
  calls.heavy.mockReset();
  calls.catalogue.mockResolvedValue([row(1, "top.mp4"), row(2, "sub/deep.mp4")]);
  calls.heavy.mockResolvedValue([{ id: 1, audio_tracks: [] }]);
  calls.preview.mockReset();
  calls.preview.mockResolvedValue({ combine_ids: [1], skipped_ids: [] });
  calls.start.mockReset();
  calls.start.mockResolvedValue({ job_id: 5 });
});
afterEach(cleanup);

describe("Compress on the browse shell", () => {
  it("opens the single library straight in, with no library picker of its own", async () => {
    renderPage("/compress");
    expect(await screen.findByText("top.mp4")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Library" })).toBeNull();
    expect(screen.queryByText("deep.mp4")).toBeNull();
    expect(screen.getByRole("link", { name: /sub/ })).toBeTruthy();
  });

  it("asks for each file's audio tracks, for the whole library", async () => {
    renderPage("/compress");
    await screen.findByText("top.mp4");
    expect(calls.heavy).toHaveBeenCalledWith(1, "video", ["audio_tracks"]);
  });

  it("asks which files combine only once ticked, and sends the pick with the job", async () => {
    renderPage("/compress");
    await screen.findByText("top.mp4");
    expect(calls.preview).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /Encoding settings/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Combine audio tracks" }));

    const line = "1 will be combined, 0 skipped (languages differ)";
    expect(await screen.findByText(line)).toBeTruthy();
    expect(calls.preview).toHaveBeenCalledWith([1]);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(await screen.findByRole("button", { name: "Select top.mp4" }));
    fireEvent.click(screen.getByRole("button", { name: "Compress" }));
    await waitFor(() => expect(calls.start).toHaveBeenCalled());
    expect(calls.start.mock.calls[0]![0]).toMatchObject({
      file_ids: [1],
      combine_audio: true,
      repair_audio: false,
    });
  });

  it("sends the repair pick with the job", async () => {
    renderPage("/compress");
    await screen.findByText("top.mp4");
    fireEvent.click(screen.getByRole("button", { name: /Encoding settings/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Repair audio" }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(await screen.findByRole("button", { name: "Select top.mp4" }));
    fireEvent.click(screen.getByRole("button", { name: "Compress" }));
    await waitFor(() => expect(calls.start).toHaveBeenCalled());
    expect(calls.start.mock.calls[0]![0]).toMatchObject({ file_ids: [1], repair_audio: true });
  });

  it("selects only what is in view", async () => {
    renderPage("/compress");
    await screen.findByText("top.mp4");
    fireEvent.click(await screen.findByRole("button", { name: "Select top.mp4" }));
    await waitFor(() => expect(screen.getByText(/1 selected/)).toBeTruthy());
    expect(screen.getByRole("button", { name: "Select all" }).hasAttribute("disabled")).toBe(true);
  });
});

describe("Copy video", () => {
  async function pickCopyVideo() {
    renderPage("/compress");
    await screen.findByText("top.mp4");
    fireEvent.click(screen.getByRole("button", { name: /Encoding settings/ }));
    fireEvent.click(screen.getByRole("button", { name: "Copy video" }));
  }

  async function selectAndFindButton() {
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(await screen.findByRole("button", { name: "Select top.mp4" }));
    return screen.getByRole("button", { name: "Compress" });
  }

  it("sends the copy codec and hides the picture settings", async () => {
    await pickCopyVideo();
    expect(screen.getByText("Quality (CRF)", { selector: "p" }).closest(".hidden")).toBeTruthy();
    fireEvent.click(await selectAndFindButton());
    await waitFor(() => expect(calls.start).toHaveBeenCalled());
    expect(calls.start.mock.calls[0]![0]).toMatchObject({ codec: "copy", max_resolution: null });
  });

  it("will not start when the audio is copied too", async () => {
    await pickCopyVideo();
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    expect((await selectAndFindButton()).hasAttribute("disabled")).toBe(true);
  });
});
