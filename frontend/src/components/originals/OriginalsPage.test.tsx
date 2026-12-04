// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { toast } from "sonner";
import { ConfirmProvider } from "@/components/ConfirmProvider";
import { OriginalsPage, type OriginalsKind } from "./OriginalsPage";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const entry = {
  path: "/lib/_originals/a.mp4",
  filename: "a.mp4",
  library_id: 1,
  library_name: "L",
  original_size: 20,
  current_path: "/lib/a.mp4",
  current_size: 10,
  savings_bytes: 10,
};

function renderPage(overrides: Partial<OriginalsKind> = {}) {
  const kind: OriginalsKind = {
    title: "Originals",
    subtitle: "Backups",
    listKey: () => ["originals-test"],
    list: vi.fn().mockResolvedValue({
      entries: [entry],
      total_original_bytes: 20,
      total_current_bytes: 10,
      total_savings_bytes: 10,
    }),
    restore: vi.fn().mockResolvedValue({}),
    restoreBatch: vi.fn().mockResolvedValue({ restored: 1, failed: [] }),
    deleteFile: vi.fn(),
    deleteLibraryOriginals: vi.fn(),
    ...overrides,
  };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ConfirmProvider>
        <MemoryRouter>
          <OriginalsPage kind={kind} />
        </MemoryRouter>
      </ConfirmProvider>
    </QueryClientProvider>,
  );
  return kind;
}

const askToRestoreOne = async () =>
  fireEvent.click(await screen.findByLabelText("Restore original"));
const askToRestoreAll = async () => fireEvent.click(await screen.findByText("Restore all"));
const confirmWith = async (name: string) =>
  fireEvent.click((await screen.findAllByRole("button", { name })).at(-1)!);

describe("OriginalsPage restore", () => {
  it("says what happens to the current version of one file", async () => {
    renderPage();
    await askToRestoreOne();
    expect(
      await screen.findByText(
        "Restore this original? The current version of the file is replaced. If the file has had several backups, the current version is moved to _originals/ instead.",
      ),
    ).toBeTruthy();
  });

  it("says what happens to the current versions on Restore all", async () => {
    renderPage();
    await askToRestoreAll();
    expect(
      await screen.findByText(
        'Restore all 1 originals for "L"? Current versions are replaced. A file with several backups gets its oldest one back, and its current version is moved to _originals/ instead.',
      ),
    ).toBeTruthy();
  });

  it("shows the server's message when a restore fails", async () => {
    renderPage({
      restore: vi.fn().mockRejectedValue(new Error('409: {"detail":"Nothing was changed"}')),
    });
    await askToRestoreOne();
    await confirmWith("Restore");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Nothing was changed"));
  });

  it("lists what Restore all could not restore", async () => {
    renderPage({
      restoreBatch: vi.fn().mockResolvedValue({
        restored: 0,
        failed: [{ path: entry.path, error: "Nothing was changed" }],
      }),
    });
    await askToRestoreAll();
    await confirmWith("Restore all");
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("1 backup was not restored", {
        description: "a.mp4: Nothing was changed",
      }),
    );
  });

  it("shows the server's message when Restore all fails outright", async () => {
    renderPage({
      restoreBatch: vi.fn().mockRejectedValue(new Error('500: {"detail":"Disk fault"}')),
    });
    await askToRestoreAll();
    await confirmWith("Restore all");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Disk fault"));
  });

  it("stays quiet when everything is restored", async () => {
    const kind = renderPage();
    await askToRestoreAll();
    await confirmWith("Restore all");
    await waitFor(() => expect(kind.list).toHaveBeenCalledTimes(2));
    expect(toast.error).not.toHaveBeenCalled();
  });
});
