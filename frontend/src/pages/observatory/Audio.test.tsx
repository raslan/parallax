// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { AudioPlayerProvider } from "@/components/observatory/AudioPlayerProvider";
import { observatoryApi } from "@/lib/api";
import { AudioEngine } from "@/lib/audio/engine";
import { fakeAudio } from "@/lib/audio/testFakes";
import type { ObsEntry, ObsFolderView } from "@/types/observatory";
import { Audio } from "./Audio";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderAt(url: string) {
  const engine = new AudioEngine(
    fakeAudio() as unknown as HTMLAudioElement,
    null,
    observatoryApi.fileUrl,
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <AudioPlayerProvider engine={engine}>
          <Audio />
        </AudioPlayerProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return engine;
}

const FIELD = "/observatory/audio?path=Audio%2FField%20recordings";

const clip = (name: string, extra: Partial<ObsEntry> = {}): ObsEntry => ({
  relPath: `Audio/Mixed/${name}`,
  name,
  kind: "audio",
  size: 1,
  mtime: 0,
  width: null,
  height: null,
  duration: 60,
  orientation: null,
  takenAt: null,
  missing: false,
  favorite: false,
  ...extra,
});

describe("Audio page", () => {
  it("shows the open folder and its recordings from ?path=", async () => {
    renderAt(FIELD);
    expect(await screen.findByRole("heading", { name: "Field recordings" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Play rain on tin roof.flac" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Play forest at dawn.wav" })).toBeTruthy();
  });

  it("lists subfolders as rows with their counts and opens one", async () => {
    renderAt("/observatory/audio?path=Audio");
    const row = await screen.findByRole("button", { name: /Podcasts/ });
    expect(within(row).getByText("2 files")).toBeTruthy();
    fireEvent.click(row);
    expect(await screen.findByRole("heading", { name: "Podcasts" })).toBeTruthy();
  });

  it("playing a row queues the folder's audio from that index", async () => {
    const engine = renderAt(FIELD);
    fireEvent.click(await screen.findByRole("button", { name: "Play forest at dawn.wav" }));
    expect(engine.currentPath).toBe("Audio/Field recordings/forest at dawn.wav");
    expect(engine.index).toBe(1);
    expect(screen.getByRole("button", { name: "Pause forest at dawn.wav" })).toBeTruthy();
  });

  it("clicking the playing row pauses it", async () => {
    renderAt(FIELD);
    fireEvent.click(await screen.findByRole("button", { name: "Play forest at dawn.wav" }));
    fireEvent.click(screen.getByRole("button", { name: "Pause forest at dawn.wav" }));
    expect(screen.getByRole("button", { name: "Play forest at dawn.wav" })).toBeTruthy();
  });

  it("a missing row is dimmed and not playable, and stays out of the queue", async () => {
    const view: ObsFolderView = {
      folder: {
        relPath: "Audio/Mixed",
        name: "Mixed",
        alias: null,
        cover: null,
        color: null,
        counts: { video: 0, image: 0, audio: 2, folders: 0 },
      },
      breadcrumbs: [{ relPath: "", name: "Library" }],
      subfolders: [],
      entries: [clip("gone.mp3", { missing: true }), clip("here.mp3")],
    };
    vi.spyOn(observatoryApi, "folder").mockResolvedValue(view);
    const engine = renderAt("/observatory/audio?path=Audio%2FMixed");
    const gone = await screen.findByRole("button", { name: "Play gone.mp3" });
    expect(gone.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(gone);
    expect(engine.currentPath).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Play here.mp3" }));
    expect(engine.currentPath).toBe("Audio/Mixed/here.mp3");
    expect(engine.index).toBe(0);
  });

  it("the Favorites view lists only favorite recordings", async () => {
    renderAt(FIELD);
    fireEvent.click(await screen.findByRole("radio", { name: "Favorites" }));
    expect(await screen.findByRole("button", { name: "Play rain on tin roof.flac" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Play forest at dawn.wav" })).toBeNull();
  });

  it("explains an empty folder", async () => {
    vi.spyOn(observatoryApi, "folder").mockResolvedValue({
      folder: {
        relPath: "Audio/Empty",
        name: "Empty",
        alias: null,
        cover: null,
        color: null,
        counts: { video: 0, image: 0, audio: 0, folders: 0 },
      },
      breadcrumbs: [{ relPath: "", name: "Library" }],
      subfolders: [],
      entries: [],
    });
    renderAt("/observatory/audio?path=Audio%2FEmpty");
    expect(await screen.findByText("No recordings here")).toBeTruthy();
  });

  it("shows an error with a retry when the folder fails", async () => {
    vi.spyOn(observatoryApi, "folder").mockRejectedValue(new Error("boom"));
    renderAt(FIELD);
    expect(await screen.findByText("Couldn't open this folder")).toBeTruthy();
  });
});
