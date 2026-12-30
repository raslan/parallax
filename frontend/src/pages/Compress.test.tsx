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
vi.mock("@/hooks/useMediaQuery", () => ({ useMediaQuery: (q: string) => q.includes("min-width") }));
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

/** The settings stand beside the files, with Codec and Quality open. */
const openAudio = () => fireEvent.click(screen.getByRole("button", { name: /^Audio/ }));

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

    openAudio();
    fireEvent.click(screen.getByRole("checkbox", { name: "Combine audio tracks" }));

    const line = "1 will be combined, 0 skipped (languages differ)";
    expect(await screen.findByText(line)).toBeTruthy();
    expect(calls.preview).toHaveBeenCalledWith([1]);
    fireEvent.click(await screen.findByRole("button", { name: "Select top.mp4" }));
    fireEvent.click(screen.getByRole("button", { name: "Compress 1 video" }));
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
    openAudio();
    fireEvent.click(screen.getByRole("checkbox", { name: "Repair audio" }));
    fireEvent.click(await screen.findByRole("button", { name: "Select top.mp4" }));
    fireEvent.click(screen.getByRole("button", { name: "Compress 1 video" }));
    await waitFor(() => expect(calls.start).toHaveBeenCalled());
    expect(calls.start.mock.calls[0]![0]).toMatchObject({ file_ids: [1], repair_audio: true });
  });

  it("selects only what is in view", async () => {
    renderPage("/compress");
    await screen.findByText("top.mp4");
    fireEvent.click(await screen.findByRole("button", { name: "Select top.mp4" }));
    await waitFor(() => expect(screen.getByText(/1 selected/)).toBeTruthy());
    expect(screen.getByRole("button", { name: "All" }).hasAttribute("disabled")).toBe(true);
  });
});

describe("selecting on Compress", () => {
  it("opens a file on click and selects it only while selecting", async () => {
    renderPage("/compress");
    fireEvent.click(await screen.findByText("top.mp4"));
    expect(await screen.findByRole("dialog", { name: "top.mp4" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close player" }));
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    fireEvent.click(screen.getByText("top.mp4"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Compress 1 video" })).toBeTruthy();
  });

  it("starts nothing when nothing is selected", async () => {
    renderPage("/compress");
    await screen.findByText("top.mp4");
    const run = screen.getByRole("button", { name: "Compress" });
    expect(run.hasAttribute("disabled")).toBe(true);
    fireEvent.click(run);
    expect(calls.start).not.toHaveBeenCalled();
  });

  it("points out the files that have the codec already, and leaves them out on request", async () => {
    localStorage.setItem("parallax-browse-scope:video", "all");
    calls.catalogue.mockResolvedValue([
      row(1, "top.mp4"),
      { ...row(2, "sub/deep.mp4"), codec: "hevc" },
    ]);
    renderPage("/compress");
    await screen.findByText("deep.mp4");
    fireEvent.click(screen.getByRole("button", { name: "Select all" }));
    expect(screen.getByText(/1 is already HEVC\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Leave it out" }));
    expect(screen.queryByText(/already HEVC/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Compress 1 video" }));
    await waitFor(() => expect(calls.start).toHaveBeenCalled());
    expect(calls.start.mock.calls[0]![0]).toMatchObject({ file_ids: [1] });
  });
});

describe("Copy video", () => {
  async function pickCopyVideo() {
    renderPage("/compress");
    await screen.findByText("top.mp4");
    fireEvent.click(screen.getByRole("button", { name: "Copy video" }));
  }

  async function selectAndFindButton() {
    fireEvent.click(await screen.findByRole("button", { name: "Select top.mp4" }));
    return screen.getByRole("button", { name: "Compress 1 video" });
  }

  it("sends the copy codec and hides the picture settings", async () => {
    await pickCopyVideo();
    expect(screen.queryByText("Quality (CRF)")).toBeNull();
    fireEvent.click(await selectAndFindButton());
    await waitFor(() => expect(calls.start).toHaveBeenCalled());
    expect(calls.start.mock.calls[0]![0]).toMatchObject({ codec: "copy", max_resolution: null });
  });

  it("will not start when the audio is copied too", async () => {
    await pickCopyVideo();
    openAudio();
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    expect((await selectAndFindButton()).hasAttribute("disabled")).toBe(true);
  });
});
