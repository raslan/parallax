// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { toast } from "sonner";
import { ConfirmProvider } from "@/components/ConfirmProvider";
import { OriginalsPage } from "./OriginalsPage";
import type { OriginalsKind } from "@/lib/originalsKind";
import { stubLayout } from "@/test-layout";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

beforeAll(() => stubLayout());

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const entry = {
  id: 7,
  path: "/lib/_originals/video/a.mp4",
  original_path: "/lib/a.mp4",
  replaced: true,
  missing: false,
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
    restoreBatch: vi.fn().mockResolvedValue({ restored: 1, failed: [], taken: [] }),
    deleteFile: vi.fn(),
    deleteUnrecorded: vi.fn().mockResolvedValue({}),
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

describe("OriginalsPage delete", () => {
  const askToDeleteOne = async () =>
    fireEvent.click(await screen.findByLabelText("Delete original"));

  it("deletes one backup only after a confirm", async () => {
    const kind = renderPage({ deleteFile: vi.fn().mockResolvedValue({}) });
    await askToDeleteOne();
    expect(
      await screen.findByText(
        'Delete the original "a.mp4" from _originals/? This cannot be undone.',
      ),
    ).toBeTruthy();
    expect(kind.deleteFile).not.toHaveBeenCalled();
    await confirmWith("Delete");
    await waitFor(() => expect(kind.deleteFile).toHaveBeenCalledWith(entry.id));
  });

  it("deletes nothing on Cancel", async () => {
    const kind = renderPage();
    await askToDeleteOne();
    await confirmWith("Cancel");
    await waitFor(() => expect(screen.queryByText(/This cannot be undone/)).toBeNull());
    expect(kind.deleteFile).not.toHaveBeenCalled();
  });

  it("shows the server's message when a delete fails", async () => {
    renderPage({
      deleteFile: vi.fn().mockRejectedValue(new Error('500: {"detail":"Read-only folder"}')),
    });
    await askToDeleteOne();
    await confirmWith("Delete");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Read-only folder"));
  });

  it("shows the server's message when Delete all fails, and lists again", async () => {
    const kind = renderPage({
      deleteLibraryOriginals: vi.fn().mockRejectedValue(new Error('500: {"detail":"Disk fault"}')),
    });
    fireEvent.click(await screen.findByText("Delete all"));
    await confirmWith("Delete all");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Disk fault"));
    await waitFor(() => expect(kind.list).toHaveBeenCalledTimes(2));
  });
});

describe("OriginalsPage restore", () => {
  it("says what happens to the current version of one file", async () => {
    renderPage();
    await askToRestoreOne();
    expect(
      await screen.findByText(
        'Put "a.mp4" back, removing the file made from it. A file changed since is left alone.',
      ),
    ).toBeTruthy();
  });

  it("says what happens to the current versions on Restore all", async () => {
    renderPage();
    await askToRestoreAll();
    expect(
      await screen.findByText(
        'Restore all 1 originals for "L"? Files made from them are removed. A file with several backups gets its oldest one back.',
      ),
    ).toBeTruthy();
  });

  it("shows the server's message when a restore fails, and lists again", async () => {
    const kind = renderPage({
      restore: vi.fn().mockRejectedValue(new Error('409: {"detail":"Nothing was changed"}')),
    });
    await askToRestoreOne();
    await confirmWith("Restore");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Nothing was changed"));
    await waitFor(() => expect(kind.list).toHaveBeenCalledTimes(2));
  });

  it("lists what Restore all could not restore", async () => {
    renderPage({
      restoreBatch: vi.fn().mockResolvedValue({
        restored: 0,
        failed: [{ id: 7, name: "a.mp4", error: "Nothing was changed" }],
        taken: [],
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

  it("shows the server's message when Restore all fails outright, and lists again", async () => {
    const kind = renderPage({
      restoreBatch: vi.fn().mockRejectedValue(new Error('500: {"detail":"Disk fault"}')),
    });
    await askToRestoreAll();
    await confirmWith("Restore all");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Disk fault"));
    await waitFor(() => expect(kind.list).toHaveBeenCalledTimes(2));
  });

  it("stays quiet when everything is restored", async () => {
    const kind = renderPage();
    await askToRestoreAll();
    await confirmWith("Restore all");
    await waitFor(() => expect(kind.list).toHaveBeenCalledTimes(2));
    expect(toast.error).not.toHaveBeenCalled();
  });
});

const taken = new Error('409: {"detail":{"name":"a.mp4","suggestion":"a (1).mp4"}}');

describe("OriginalsPage name in use", () => {
  it("offers the numbered name and restores under it only when accepted", async () => {
    const kind = renderPage({
      restore: vi.fn().mockRejectedValueOnce(taken).mockResolvedValue({}),
    });
    await askToRestoreOne();
    await confirmWith("Restore");
    await confirmWith("Restore as a (1).mp4");
    await waitFor(() => expect(kind.restore).toHaveBeenLastCalledWith(7, true));
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("changes nothing when the numbered name is turned down", async () => {
    const kind = renderPage({ restore: vi.fn().mockRejectedValue(taken) });
    await askToRestoreOne();
    await confirmWith("Restore");
    await confirmWith("Cancel");
    await waitFor(() => expect(kind.list).toHaveBeenCalledTimes(2));
    expect(kind.restore).toHaveBeenCalledTimes(1);
  });

  it("offers numbered names for the rest after Restore all", async () => {
    const kind = renderPage({
      restoreBatch: vi
        .fn()
        .mockResolvedValueOnce({
          restored: 0,
          failed: [],
          taken: [{ id: 7, name: "a.mp4", suggestion: "a (1).mp4" }],
        })
        .mockResolvedValue({ restored: 1, failed: [], taken: [] }),
    });
    await askToRestoreAll();
    await confirmWith("Restore all");
    await confirmWith("Restore with numbers");
    await waitFor(() => expect(kind.restoreBatch).toHaveBeenLastCalledWith([7], true));
  });
});

describe("OriginalsPage file with no record", () => {
  const stray = {
    ...entry,
    id: null,
    path: "/lib/_originals/video/stray.mp4",
    original_path: null,
    filename: "stray.mp4",
    replaced: false,
    current_path: null,
    current_size: null,
    savings_bytes: null,
  };

  it("can be deleted by path but not restored", async () => {
    const kind = renderPage({
      list: vi.fn().mockResolvedValue({
        entries: [stray],
        total_original_bytes: 20,
        total_current_bytes: 0,
        total_savings_bytes: 0,
      }),
    });
    const restore = (await screen.findByLabelText("Restore original")) as HTMLButtonElement;
    expect(restore.disabled).toBe(true);
    expect(screen.getByText(/No record of where this came from/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Delete original"));
    await confirmWith("Delete");
    await waitFor(() => expect(kind.deleteUnrecorded).toHaveBeenCalledWith(stray.path));
  });
});
