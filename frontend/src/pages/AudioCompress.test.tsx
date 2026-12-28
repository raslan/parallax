// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";

const start = vi.hoisted(() => vi.fn());

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  const row = (id: number, name: string, codec: string) => ({
    id,
    kind: "audio",
    library_id: 10,
    rel_path: name,
    name,
    codec,
    size: 5_000_000,
    duration: 100,
    has_thumbnail: false,
    has: [],
    missing: [],
  });
  const codec = (id: string, label: string) => ({
    id,
    label,
    encoder: id,
    ext: `.${id}`,
    bitrate_min: 32,
    bitrate_default: 128,
    bitrate_max: 256,
    tiers: [],
  });
  return {
    ...actual,
    observatoryApi: { data: () => Promise.resolve({ favorites: [], aliases: [], covers: [] }) },
    api: {
      ...actual.api,
      getLibraryFolders: () =>
        Promise.resolve([
          { id: 1, name: "Talks", path: "/media/talks", libraries: [{ kind: "audio", id: 10 }] },
        ]),
      getCatalogue: () =>
        Promise.resolve([
          row(1, "a.opus", "opus"),
          row(2, "b.mp3", "mp3"),
          row(3, "c.flac", "flac"),
        ]),
      getJobs: () => Promise.resolve([]),
    },
    audioLibrariesApi: {
      ...actual.audioLibrariesApi,
      listLibraries: () =>
        Promise.resolve([{ id: 10, name: "Talks", path: "/media/talks", file_count: 3 }]),
    },
    audioCompressApi: {
      codecs: () => Promise.resolve([codec("opus", "Opus"), codec("mp3", "MP3")]),
      aboveTarget: () =>
        Promise.resolve({ file_ids: [1, 2, 3], skip_ids: [], same_codec_headroom_pct: 15 }),
      start: (body: unknown) => start(body) as unknown,
    },
  };
});
vi.mock("@/hooks/useLiveFiles", () => ({ useLiveFiles: () => {} }));

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

import { AudioCompress } from "./AudioCompress";

beforeEach(() => {
  localStorage.clear();
  start.mockReset();
  start.mockResolvedValue({ job_id: 5 });
});
afterEach(cleanup);

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/audio-compress"]}>
        <AudioCompress />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function startedIds() {
  fireEvent.click(screen.getByRole("button", { name: "Compress" }));
  await waitFor(() => expect(start).toHaveBeenCalled());
  return (start.mock.calls[0]![0] as { file_ids: number[] }).file_ids;
}

it("selects every file not in the target codec", async () => {
  renderPage();
  fireEvent.click(await screen.findByRole("button", { name: /not Opus/ }));
  expect(await startedIds()).toEqual([2, 3]);
});

it("follows the codec picked in the settings", async () => {
  renderPage();
  await screen.findByRole("button", { name: /not Opus/ });
  fireEvent.click(screen.getByRole("button", { name: /Encoding settings/ }));
  fireEvent.click(await screen.findByRole("button", { name: "MP3" }));
  fireEvent.click(await screen.findByRole("button", { name: /not MP3/ }));
  expect(await startedIds()).toEqual([1, 3]);
});
