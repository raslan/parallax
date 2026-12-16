// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { CurrentRootProvider } from "@/components/observatory/CurrentRootProvider";
import { ObservatoryHeader } from "@/components/observatory/ObservatoryHeader";
import { toast } from "sonner";
import { api, audioLibrariesApi, imageApi } from "@/lib/api";
import { queryClient } from "@/lib/queryClient";
import { mockObservatoryApi } from "@/test/mockObservatoryApi";
import type { Job } from "@/types/job";
import type { LibraryFolder } from "@/types/libraryFolder";
import { Folders } from "./Folders";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() } }));

mockObservatoryApi();

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  for (const prop of ["clientWidth", "offsetWidth"]) {
    Object.defineProperty(HTMLElement.prototype, prop, { configurable: true, value: 1000 });
  }
  for (const prop of ["clientHeight", "offsetHeight"]) {
    Object.defineProperty(HTMLElement.prototype, prop, { configurable: true, value: 600 });
  }
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 1000,
      bottom: 600,
      width: 1000,
      height: 600,
    }) as DOMRect;
  Element.prototype.scrollIntoView = () => {};
});

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.restoreAllMocks();
  vi.mocked(toast.error).mockClear();
  vi.mocked(toast.info).mockClear();
});

const folder = (over: Partial<LibraryFolder> = {}): LibraryFolder => ({
  id: 1,
  name: "Observatory",
  path: "/media/observatory",
  libraries: [
    { kind: "video", id: 11 },
    { kind: "image", id: 12 },
    { kind: "audio", id: 13 },
  ],
  removed_kinds: [],
  obs_media_start: null,
  obs_audio_start: null,
  ...over,
});

function renderLibrary() {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/observatory/folders?path=Travel%2FJapan%202023"]}>
        <CurrentRootProvider>
          <ObservatoryHeader onOpenSearch={() => {}} />
          <Folders />
        </CurrentRootProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const runningJob = { id: 7, type: "scan", status: "running", progress: 40, library_id: 11 } as Job;

function startsScans() {
  return {
    video: vi.spyOn(api, "scanLibrary").mockResolvedValue({ message: "ok" }),
    image: vi.spyOn(imageApi, "scanLibrary").mockResolvedValue({ job_id: 2 } as never),
    audio: vi.spyOn(audioLibrariesApi, "scanLibrary").mockResolvedValue({ job_id: 3 }),
  };
}

describe("with no folder added", () => {
  it("points at Settings and offers no rescan", async () => {
    vi.spyOn(api, "getLibraryFolders").mockResolvedValue([]);
    renderLibrary();
    expect(await screen.findByText("Add your media folder", { selector: "h3" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open Settings" }).getAttribute("href")).toBe(
      "/settings?tab=libraries",
    );
    expect(screen.queryByRole("button", { name: "Refresh" })).toBeNull();
  });
});

describe("Refresh", () => {
  it("starts the listing scan of each type of the folder", async () => {
    vi.spyOn(api, "getLibraryFolders").mockResolvedValue([folder()]);
    const scans = startsScans();
    renderLibrary();
    fireEvent.click(await screen.findByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(scans.video).toHaveBeenCalledWith(11, false));
    expect(scans.image).toHaveBeenCalledWith(12, {
      run_phash: false,
      run_nudenet: false,
      reset: false,
    });
    expect(scans.audio).toHaveBeenCalledWith(13, false);
  });

  it("waits while a scan of the folder runs", async () => {
    vi.spyOn(api, "getLibraryFolders").mockResolvedValue([folder()]);
    vi.spyOn(api, "getJobs").mockResolvedValue([runningJob]);
    const scans = startsScans();
    renderLibrary();
    const busy = await screen.findByRole("button", { name: "Scanning your folder" });
    expect(busy.hasAttribute("disabled")).toBe(true);
    fireEvent.click(busy);
    expect(scans.video).not.toHaveBeenCalled();
  });

  it("is not a failure when a scan is already running (409)", async () => {
    vi.spyOn(api, "getLibraryFolders").mockResolvedValue([folder()]);
    startsScans();
    vi.spyOn(api, "scanLibrary").mockRejectedValue(new Error('409: {"detail":"running"}'));
    renderLibrary();
    fireEvent.click(await screen.findByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(api.scanLibrary).toHaveBeenCalled());
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("says so when the scan could not start", async () => {
    vi.spyOn(api, "getLibraryFolders").mockResolvedValue([folder()]);
    startsScans();
    vi.spyOn(api, "scanLibrary").mockRejectedValue(new Error('500: {"detail":"boom"}'));
    renderLibrary();
    fireEvent.click(await screen.findByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });
});
