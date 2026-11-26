// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { toast } from "sonner";
import { api, observatoryApi } from "@/lib/api";
import { queryClient } from "@/lib/queryClient";
import { mockObservatoryApi } from "@/test/mockObservatoryApi";
import type { Job } from "@/types/job";
import type { ObsRootState } from "@/types/observatory";
import { Library } from "./Library";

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

const state = (over: Partial<ObsRootState> = {}): ObsRootState => ({
  root: "/media/observatory",
  lastScanAt: "2026-11-26T10:00:00Z",
  lastScanStatus: "ok",
  scanActive: false,
  ...over,
});

const NO_ROOT = state({ root: null, lastScanAt: null, lastScanStatus: null });

function renderLibrary() {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/observatory?path=Travel%2FJapan%202023"]}>
        <Library />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** The running scan job, as the Jobs list reports it. */
function runningScan(progress: number) {
  const job = { id: 7, type: "observatory_scan", status: "running", progress } as Job;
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
    let current = NO_ROOT;
    let reads = 0;
    vi.spyOn(observatoryApi, "root").mockImplementation(async () => {
      // After the choice the scan runs for the first refetch and is done by the next poll.
      if (current === NO_ROOT || ++reads > 1) return current;
      return state({ scanActive: true, lastScanAt: null, lastScanStatus: null });
    });
    const setRoot = vi.spyOn(observatoryApi, "setRoot").mockImplementation(async () => {
      current = state();
      return { ...state({ scanActive: true, lastScanAt: null, lastScanStatus: null }), jobId: 7 };
    });
    runningScan(40);

    renderLibrary();
    expect(await screen.findByText("Choose your media folder", { selector: "h3" })).toBeTruthy();
    await chooseFolder();

    await waitFor(() => expect(setRoot).toHaveBeenCalledWith("/media", undefined));
    expect(await screen.findByText(/Scanning your folder/)).toBeTruthy();
    expect(await screen.findByText(/40%/)).toBeTruthy();
    // The poll ends the scan, and the refreshed library appears with its "Updated" line.
    expect(await screen.findByText(/^Updated/, undefined, { timeout: 5000 })).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Kyoto rain.mp4" })).toBeTruthy();
  }, 10000);

  it("asks to confirm when the server says so, then sends confirm", async () => {
    browsePicker();
    vi.spyOn(observatoryApi, "root").mockResolvedValue(NO_ROOT);
    const setRoot = vi
      .spyOn(observatoryApi, "setRoot")
      .mockRejectedValueOnce(new Error('409: {"detail":"Needs a yes","code":"needs_confirm"}'))
      .mockResolvedValue({ ...state(), jobId: null });

    renderLibrary();
    await chooseFolder();
    expect(await screen.findByText(/Your favorites, names and covers are kept/)).toBeTruthy();
    expect(setRoot).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(setRoot).toHaveBeenLastCalledWith("/media", true));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull());
  });

  it("shows the server's message for any other refusal", async () => {
    browsePicker();
    vi.spyOn(observatoryApi, "root").mockResolvedValue(NO_ROOT);
    vi.spyOn(observatoryApi, "setRoot").mockRejectedValue(
      new Error('409: {"detail":"That folder overlaps another one","code":"root_overlaps"}'),
    );
    renderLibrary();
    await chooseFolder();
    expect(await screen.findByText("That folder overlaps another one")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
  });
});

describe("scan status", () => {
  it("unavailable shows the warning and keeps the old view", async () => {
    vi.spyOn(observatoryApi, "root").mockResolvedValue(state({ lastScanStatus: "unavailable" }));
    renderLibrary();
    expect(await screen.findByText(/can't reach your folder/)).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Kyoto rain.mp4" })).toBeTruthy();
  });

  it("root_changed asks to choose the folder again", async () => {
    browsePicker();
    vi.spyOn(observatoryApi, "root").mockResolvedValue(state({ lastScanStatus: "root_changed" }));
    renderLibrary();
    expect(await screen.findByText("The folder changed. Choose it again to rescan.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Choose folder" }));
    expect(await screen.findByRole("dialog", { name: "Choose media folder" })).toBeTruthy();
  });

  it("disables Rescan while a scan runs and does not start another", async () => {
    vi.spyOn(observatoryApi, "root").mockResolvedValue(state({ scanActive: true }));
    runningScan(10);
    const scan = vi.spyOn(observatoryApi, "scan");
    renderLibrary();
    const button = await screen.findByRole("button", { name: "Rescan" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button);
    expect(scan).not.toHaveBeenCalled();
    expect(await screen.findByRole("button", { name: "Kyoto rain.mp4" })).toBeTruthy();
  });

  it("Rescan starts a scan", async () => {
    vi.spyOn(observatoryApi, "root").mockResolvedValue(state());
    runningScan(5);
    const scan = vi.spyOn(observatoryApi, "scan");
    renderLibrary();
    fireEvent.click(await screen.findByRole("button", { name: "Rescan" }));
    await waitFor(() => expect(scan).toHaveBeenCalledTimes(1));
  });

  it("a scan_active answer says so and starts no job poll", async () => {
    vi.spyOn(observatoryApi, "root").mockResolvedValue(state());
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
    vi.spyOn(observatoryApi, "root").mockResolvedValue(state());
    vi.spyOn(observatoryApi, "scan").mockRejectedValue(new Error("500: boom"));
    renderLibrary();
    fireEvent.click(await screen.findByRole("button", { name: "Rescan" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("500: boom"));
  });
});

describe("changing the folder", () => {
  it("Change folder opens the picker at the current folder and the confirm flow works", async () => {
    const browse = vi
      .spyOn(api, "fsBrowse")
      .mockResolvedValue({ path: "/media/observatory", dirs: [], parent: "/media" });
    vi.spyOn(observatoryApi, "root").mockResolvedValue(state());
    let finish: (v: Awaited<ReturnType<typeof observatoryApi.setRoot>>) => void = () => {};
    const setRoot = vi
      .spyOn(observatoryApi, "setRoot")
      .mockRejectedValueOnce(new Error('409: {"detail":"Needs a yes","code":"needs_confirm"}'))
      .mockImplementation(() => new Promise((resolve) => (finish = resolve)));

    renderLibrary();
    fireEvent.click(await screen.findByRole("button", { name: "Change folder" }));
    expect(await screen.findByText(/Now using \/media\/observatory/)).toBeTruthy();
    expect(browse).toHaveBeenCalledWith("/media/observatory");

    fireEvent.click(await screen.findByRole("button", { name: /Select "observatory"/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(setRoot).toHaveBeenLastCalledWith("/media/observatory", true));
    // While the confirmed request runs the dialog stays on the confirm step.
    expect(screen.getByText(/Your favorites, names and covers are kept/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Confirm" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    finish({ ...state(), jobId: null });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull());
  });

  it("disables the folder choice while it is being sent", async () => {
    browsePicker();
    vi.spyOn(observatoryApi, "root").mockResolvedValue(NO_ROOT);
    vi.spyOn(observatoryApi, "setRoot").mockImplementation(() => new Promise(() => {}));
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
    vi.spyOn(observatoryApi, "root").mockResolvedValue(state());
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
