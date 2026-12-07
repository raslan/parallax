// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { toast } from "sonner";
import { ConfirmProvider } from "@/components/ConfirmProvider";
import { CurrentRootProvider } from "@/components/observatory/CurrentRootProvider";
import { api, observatoryApi } from "@/lib/api";
import { mockObservatoryApi } from "@/test/mockObservatoryApi";
import { Settings } from "./Settings";
import { stubLayout } from "@/test-layout";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() } }));

mockObservatoryApi();

beforeAll(() => stubLayout());

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.mocked(toast.success).mockClear();
});

function Where() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{pathname + search}</p>;
}

function renderSettings() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/observatory/settings"]}>
        <ConfirmProvider>
          <CurrentRootProvider>
            <Where />
            <Routes>
              <Route path="/observatory/settings" element={<Settings />} />
              <Route path="/observatory" element={<p>Library page</p>} />
            </Routes>
          </CurrentRootProvider>
        </ConfirmProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const waitForList = () => screen.findByText("/media/observatory", { exact: false });

describe("Observatory settings", () => {
  it("lists each library with its path, file count and last scan", async () => {
    renderSettings();
    await waitForList();
    expect(screen.getByText(/\/media\/observatory · 7,000 files · not scanned yet/)).toBeTruthy();
    expect(screen.getByText(/\/media\/podcasts · 4 files/)).toBeTruthy();
    expect(screen.getByText("· current")).toBeTruthy();
  });

  it("Make current remembers the library and opens its Library page", async () => {
    renderSettings();
    await waitForList();
    fireEvent.click(screen.getByRole("button", { name: /Make current Podcasts/ }));
    expect(await screen.findByText("Library page")).toBeTruthy();
    expect(screen.getByTestId("where").textContent).toBe("/observatory?root=2");
    expect(localStorage.getItem("parallax-observatory-root")).toBe("2");
  });

  it("Rescan starts a scan of that library", async () => {
    const scan = vi.spyOn(observatoryApi, "scan");
    renderSettings();
    await waitForList();
    fireEvent.click(screen.getByRole("button", { name: /Rescan Podcasts/ }));
    await waitFor(() => expect(scan).toHaveBeenCalledWith(2));
  });

  it("Refresh data asks first, then re-reads that library's files and says so", async () => {
    const refresh = vi.spyOn(observatoryApi, "refresh");
    renderSettings();
    await waitForList();
    fireEvent.click(screen.getByRole("button", { name: /Refresh data Podcasts/ }));
    expect(await screen.findByText("Refresh data for “Podcasts”?")).toBeTruthy();
    expect(refresh).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Refresh data" }));
    await waitFor(() => expect(refresh).toHaveBeenCalledWith(2));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Refreshing file data"));
  });

  it("Cancelling the Refresh data question starts nothing", async () => {
    const refresh = vi.spyOn(observatoryApi, "refresh");
    renderSettings();
    await waitForList();
    fireEvent.click(screen.getByRole("button", { name: /Refresh data Podcasts/ }));
    await screen.findByText("Refresh data for “Podcasts”?");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByText("Refresh data for “Podcasts”?")).toBeNull());
    expect(refresh).not.toHaveBeenCalled();
  });

  it("Refresh data waits while a scan of that library is running", async () => {
    const listed = await observatoryApi.roots();
    vi.spyOn(observatoryApi, "roots").mockResolvedValue(
      listed.map((r) => (r.id === 2 ? { ...r, scanActive: true } : r)),
    );
    renderSettings();
    await waitForList();
    const busy = screen.getByRole("button", { name: /Refresh data Podcasts/ }) as HTMLButtonElement;
    const idle = screen.getByRole("button", {
      name: /Refresh data Observatory/,
    }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    expect(idle.disabled).toBe(false);
  });

  it("Remove asks first and nothing is removed until a button is pressed", async () => {
    const remove = vi.spyOn(observatoryApi, "removeRoot");
    renderSettings();
    await waitForList();
    fireEvent.click(screen.getByRole("button", { name: /Remove… Podcasts/ }));
    expect(await screen.findByText("Remove “Podcasts”?")).toBeTruthy();
    expect(screen.getByText("Keeping: 38 favorites, 12 folder names")).toBeTruthy();
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Remove, keep favorites and names" }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith(2, true));
    await waitFor(() => expect(screen.queryByText("Remove “Podcasts”?")).toBeNull());
    // It now shows under Removed libraries.
    expect(await screen.findByRole("button", { name: /Restore Podcasts/ })).toBeTruthy();
  });

  it("Remove and delete them too sends keep=false", async () => {
    const remove = vi.spyOn(observatoryApi, "removeRoot");
    renderSettings();
    await waitForList();
    fireEvent.click(screen.getByRole("button", { name: /Remove… Podcasts/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Remove and delete them too" }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith(2, false));
  });

  it("Remove all appears with two libraries and asks before removing them", async () => {
    const removeAll = vi.spyOn(observatoryApi, "removeAllRoots");
    renderSettings();
    await waitForList();
    fireEvent.click(screen.getByRole("button", { name: "Remove all…" }));
    expect(await screen.findByText("Remove all 2 libraries?")).toBeTruthy();
    expect(screen.getByText("Keeping: 41 favorites, 14 folder names")).toBeTruthy();
    expect(removeAll).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Remove and delete them too" }));
    await waitFor(() => expect(removeAll).toHaveBeenCalledWith(false));
  });

  it("does not offer Remove all with one library", async () => {
    vi.spyOn(observatoryApi, "roots").mockResolvedValue([
      {
        id: 1,
        path: "/media/observatory",
        name: "Observatory",
        position: 0,
        lastScanAt: null,
        lastScanStatus: null,
        scanActive: false,
        audioStart: null,
        fileCount: 1,
        favorites: 0,
        names: 0,
      },
    ]);
    renderSettings();
    await waitForList();
    expect(screen.queryByRole("button", { name: "Remove all…" })).toBeNull();
  });

  it("lists removed libraries with counts; Restore brings one back", async () => {
    const restore = vi.spyOn(observatoryApi, "restoreRoot");
    renderSettings();
    expect(await screen.findByText(/\/media\/phone · 2 favorites · 1 folder name/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Restore Old phone dump/ }));
    await waitFor(() => expect(restore).toHaveBeenCalledWith(3));
    expect(await screen.findByText(/\/media\/phone · 0 files/)).toBeTruthy();
  });

  it("a failed Restore shows the server's sentence and leaves the list alone", async () => {
    vi.spyOn(observatoryApi, "restoreRoot").mockRejectedValue(
      new Error('409: {"detail":"That folder is no longer there."}'),
    );
    renderSettings();
    fireEvent.click(await screen.findByRole("button", { name: /Restore Old phone dump/ }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("That folder is no longer there."),
    );
    expect(screen.getByText(/\/media\/phone/)).toBeTruthy();
  });

  it("Delete for good asks, then forgets the library's favorites and names", async () => {
    const forget = vi.spyOn(observatoryApi, "deleteRootData");
    renderSettings();
    fireEvent.click(await screen.findByRole("button", { name: /Delete for good… Old phone dump/ }));
    expect(await screen.findByText("Delete “Old phone dump” for good?")).toBeTruthy();
    expect(forget).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete favorites and names" }));
    await waitFor(() => expect(forget).toHaveBeenCalledWith(3));
    await waitFor(() => expect(screen.queryByText(/Old phone dump/)).toBeNull());
  });

  it("clears the cached previews and says how many went", async () => {
    const clear = vi.spyOn(observatoryApi, "clearCache").mockResolvedValue({ removed: 5 });
    renderSettings();
    fireEvent.click(
      await screen.findByRole("button", { name: "Clear cached previews and converted audio" }),
    );
    await waitFor(() => expect(clear).toHaveBeenCalled());
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Cleared 5 cached files"));
  });

  it("sets and clears a library's audio start from its own folders", async () => {
    const patch = vi.spyOn(observatoryApi, "patchRoot");
    renderSettings();
    fireEvent.click(
      await screen.findByRole("button", { name: /Choose where audio starts in Podcasts/ }),
    );
    const dialog = await screen.findByRole("dialog", { name: /Where audio starts in Podcasts/ });
    fireEvent.click(await within(dialog).findByRole("button", { name: "Episodes" }));
    // The folder's own view loads before it can be chosen.
    await within(dialog).findByRole("navigation", { name: "Folder path" });
    await waitFor(() =>
      expect(
        (within(dialog).getByRole("button", { name: "Use this folder" }) as HTMLButtonElement)
          .disabled,
      ).toBe(false),
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Use this folder" }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith(2, { audioStart: "Episodes" }));
    expect(await screen.findByText(/Audio starts in “Episodes”/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Clear where audio starts in Podcasts/ }));
    await waitFor(() => expect(patch).toHaveBeenLastCalledWith(2, { audioStart: null }));
  });

  it("with no library shows the add-library step", async () => {
    vi.spyOn(observatoryApi, "roots").mockResolvedValue([]);
    vi.spyOn(api, "fsBrowse").mockResolvedValue({ path: "/media", dirs: [], parent: null });
    renderSettings();
    expect(await screen.findByText("Choose your media folder")).toBeTruthy();
    expect(screen.queryByText("Libraries")).toBeNull();
    expect(screen.queryByText("Other settings")).toBeNull();
  });

  it("+ Add library adds the chosen folder and shows a refusal inline", async () => {
    vi.spyOn(api, "fsBrowse").mockResolvedValue({ path: "/media", dirs: [], parent: null });
    const add = vi
      .spyOn(observatoryApi, "addRoot")
      .mockRejectedValueOnce(new Error('409: {"detail":"That folder overlaps another one"}'));
    renderSettings();
    await waitForList();
    fireEvent.click(screen.getByRole("button", { name: "Add library" }));
    fireEvent.click(await screen.findByRole("button", { name: /Select "media"/ }));
    expect(await screen.findByText("That folder overlaps another one")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: /Select "media"/ }));
    await waitFor(() => expect(add).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Add a library" })).toBeNull());
  });
});
