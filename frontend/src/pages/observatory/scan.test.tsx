// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { CurrentRootProvider } from "@/components/observatory/CurrentRootProvider";
import { ObservatoryHeader } from "@/components/observatory/ObservatoryHeader";
import { toast } from "sonner";
import { api, observatoryApi } from "@/lib/api";
import { queryClient } from "@/lib/queryClient";
import { mockObservatoryApi } from "@/test/mockObservatoryApi";
import type { Job } from "@/types/job";
import type { ObsRoot } from "@/types/observatory";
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

/** The library list the server answers: one library. */
const lib = (over: Partial<ObsRoot> = {}): ObsRoot => ({
  id: 1,
  path: "/media/observatory",
  name: "Observatory",
  position: 0,
  lastScanAt: "2026-11-26T10:00:00Z",
  lastScanStatus: "ok",
  scanActive: false,
  audioStart: null,
  fileCount: 7000,
  favorites: 0,
  names: 0,
  ...over,
});
const NO_LIBRARY: ObsRoot[] = [];

/** A page under the header, which carries Rescan and the scan's progress. */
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

/** The running scan job, as the Jobs list reports it. */
function runningScan(progress: number) {
  const job = {
    id: 7,
    type: "observatory_scan",
    status: "running",
    progress,
    settings: JSON.stringify({ root_id: 1 }),
  } as Job;
  vi.spyOn(api, "getJobs").mockResolvedValue([job]);
  vi.spyOn(api, "getJob").mockResolvedValue(job);
}

function browsePicker() {
  vi.spyOn(api, "fsBrowse").mockResolvedValue({ path: "/media", dirs: ["pics"], parent: null });
}

async function chooseFolder() {
  fireEvent.click(await screen.findByRole("button", { name: "Choose folder" }));
  fireEvent.click(await screen.findByRole("button", { name: /Select "media"/ }));
}

describe("choosing the folder", () => {
  it("with no folder shows the picker, starts a scan and shows progress then the library", async () => {
    browsePicker();
    let current = NO_LIBRARY;
    let reads = 0;
    vi.spyOn(observatoryApi, "roots").mockImplementation(async () => {
      // After the choice the scan runs for the first refetch and is done by the next poll.
      if (current === NO_LIBRARY || ++reads > 1) return current;
      return [lib({ scanActive: true, lastScanAt: null, lastScanStatus: null })];
    });
    const addRoot = vi.spyOn(observatoryApi, "addRoot").mockImplementation(async () => {
      current = [lib()];
      return { ...lib({ scanActive: true, lastScanAt: null, lastScanStatus: null }), jobId: 7 };
    });
    runningScan(40);

    renderLibrary();
    expect(await screen.findByText("Choose your media folder", { selector: "h3" })).toBeTruthy();
    await chooseFolder();

    await waitFor(() => expect(addRoot).toHaveBeenCalledWith("/media"));
    const progress = await screen.findByRole("button", { name: "Scanning your folder: 40%" });
    expect(progress.textContent).toBe("40%");
    // The poll ends the scan: the header offers Rescan again and the library appears.
    expect(await screen.findByRole("button", { name: "Rescan" }, { timeout: 9000 })).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Kyoto rain.mp4" })).toBeTruthy();
  }, 14000);

  it("shows the server's message for a refusal", async () => {
    browsePicker();
    vi.spyOn(observatoryApi, "roots").mockResolvedValue(NO_LIBRARY);
    vi.spyOn(observatoryApi, "addRoot").mockRejectedValue(
      new Error('409: {"detail":"That folder overlaps another one","code":"root_overlaps"}'),
    );
    renderLibrary();
    await chooseFolder();
    expect(await screen.findByText("That folder overlaps another one")).toBeTruthy();
    expect(vi.mocked(toast.error)).not.toHaveBeenCalled();
  });
});

describe("scan status", () => {
  it("unavailable shows the warning and keeps the old view", async () => {
    vi.spyOn(observatoryApi, "roots").mockResolvedValue([lib({ lastScanStatus: "unavailable" })]);
    renderLibrary();
    expect(await screen.findByText(/can't reach your folder/)).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Kyoto rain.mp4" })).toBeTruthy();
  });

  it("root_changed points to the libraries list", async () => {
    vi.spyOn(observatoryApi, "roots").mockResolvedValue([lib({ lastScanStatus: "root_changed" })]);
    renderLibrary();
    expect(await screen.findByText(/The folder changed\. Remove this library/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Manage libraries" }).getAttribute("href")).toBe(
      "/observatory/settings",
    );
  });

  it("disables Rescan while a scan runs and does not start another", async () => {
    vi.spyOn(observatoryApi, "roots").mockResolvedValue([lib({ scanActive: true })]);
    runningScan(10);
    const scan = vi.spyOn(observatoryApi, "scan");
    renderLibrary();
    const button = await screen.findByRole("button", { name: /^Scanning your folder/ });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button);
    expect(scan).not.toHaveBeenCalled();
    expect(await screen.findByRole("button", { name: "Kyoto rain.mp4" })).toBeTruthy();
  });

  it("Rescan starts a scan", async () => {
    vi.spyOn(observatoryApi, "roots").mockResolvedValue([lib()]);
    runningScan(5);
    const scan = vi.spyOn(observatoryApi, "scan");
    renderLibrary();
    fireEvent.click(await screen.findByRole("button", { name: "Rescan" }));
    await waitFor(() => expect(scan).toHaveBeenCalledTimes(1));
    expect(scan).toHaveBeenCalledWith(1);
  });

  it("does not follow the scan job of another library", async () => {
    vi.spyOn(observatoryApi, "roots").mockResolvedValue([lib({ scanActive: true })]);
    const other = {
      id: 8,
      type: "observatory_scan",
      status: "running",
      progress: 60,
      settings: JSON.stringify({ root_id: 2 }),
    } as Job;
    const getJobs = vi.spyOn(api, "getJobs").mockResolvedValue([other]);
    vi.spyOn(api, "getJob").mockResolvedValue(other);
    renderLibrary();
    expect(await screen.findByRole("button", { name: "Scanning your folder" })).toBeTruthy();
    await waitFor(() => expect(getJobs).toHaveBeenCalled());
    expect(screen.queryByText(/60%/)).toBeNull();
  });

  it("a scan_active answer says so and starts no job poll", async () => {
    vi.spyOn(observatoryApi, "roots").mockResolvedValue([lib()]);
    vi.spyOn(observatoryApi, "scan").mockRejectedValue(
      new Error('409: {"detail":"A scan is already running","code":"scan_active"}'),
    );
    const getJob = vi.spyOn(api, "getJob");
    renderLibrary();
    fireEvent.click(await screen.findByRole("button", { name: "Rescan" }));
    await waitFor(() => expect(toast.info).toHaveBeenCalledWith("A scan is already running"));
    expect(getJob).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("a failed rescan toasts through the shared handler", async () => {
    vi.spyOn(observatoryApi, "roots").mockResolvedValue([lib()]);
    vi.spyOn(observatoryApi, "scan").mockRejectedValue(new Error('500: {"detail":"boom"}'));
    renderLibrary();
    fireEvent.click(await screen.findByRole("button", { name: "Rescan" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("boom"));
  });
});

describe("adding the first library", () => {
  it("disables the folder choice while it is being sent", async () => {
    browsePicker();
    vi.spyOn(observatoryApi, "roots").mockResolvedValue(NO_LIBRARY);
    vi.spyOn(observatoryApi, "addRoot").mockImplementation(() => new Promise(() => {}));
    renderLibrary();
    await chooseFolder();
    await waitFor(() =>
      // A button inside a disabled fieldset is disabled without its own attribute.
      expect(screen.getByRole("button", { name: /Select "media"/ }).matches(":disabled")).toBe(
        true,
      ),
    );
  });
});

describe("a finished job", () => {
  it("refreshes every Observatory view", async () => {
    vi.spyOn(observatoryApi, "roots").mockResolvedValue([lib()]);
    vi.spyOn(api, "getJobs").mockResolvedValue([]);
    vi.spyOn(api, "getJob").mockResolvedValue({
      id: 1,
      type: "observatory_scan",
      status: "completed",
      progress: 100,
    } as Job);
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    renderLibrary();
    fireEvent.click(await screen.findByRole("button", { name: "Rescan" }));
    await waitFor(() =>
      expect(
        invalidate.mock.calls.some(
          ([filter]) => JSON.stringify(filter?.queryKey) === '["observatory"]' && filter?.predicate,
        ),
      ).toBe(true),
    );
  });
});
