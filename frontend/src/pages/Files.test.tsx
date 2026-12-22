// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { closeViewOptions, openViewOptions } from "@/test/viewOptions";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import type { CatalogueRow } from "@/types/catalogue";

const calls = vi.hoisted(() => ({
  catalogue: vi.fn(),
  del: vi.fn(),
  rename: vi.fn(),
  listFolders: vi.fn(),
  mergePreview: vi.fn(),
  merge: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: calls.toast, error: vi.fn() }),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    folderOpsApi: {
      rename: calls.rename,
      listFolders: calls.listFolders,
      mergePreview: calls.mergePreview,
      merge: calls.merge,
    },
    api: {
      ...actual.api,
      getLibraryFolders: () =>
        Promise.resolve([
          { id: 1, name: "Movies", path: "/media/movies", libraries: [{ kind: "video", id: 10 }] },
          { id: 2, name: "Shows", path: "/media/shows", libraries: [{ kind: "video", id: 20 }] },
        ]),
      getLibraries: () =>
        Promise.resolve([
          { id: 10, name: "Movies", path: "/media/movies", file_count: 3 },
          { id: 20, name: "Shows", path: "/media/shows", file_count: 5 },
        ]),
      getCatalogue: (...a: unknown[]) => calls.catalogue(...a) as unknown,
      deleteCleanupFiles: (...a: unknown[]) => calls.del(...a) as unknown,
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
Element.prototype.scrollIntoView = () => {};

import { Files } from "./Files";
import { ConfirmProvider } from "@/components/ConfirmProvider";

const row = (id: number, rel_path: string): CatalogueRow => ({
  id,
  kind: "video",
  library_id: 10,
  rel_path,
  name: rel_path.split("/").pop() ?? rel_path,
  size: 100,
  has_thumbnail: false,
  has: [],
  missing: [],
});

function renderPage(url: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ConfirmProvider>
        <MemoryRouter initialEntries={[url]}>
          <Files />
        </MemoryRouter>
      </ConfirmProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  calls.catalogue.mockReset();
  calls.del.mockReset();
  calls.del.mockResolvedValue(undefined);
  calls.catalogue.mockResolvedValue([row(1, "top.mp4"), row(2, "sub/deep.mp4")]);
  for (const f of [calls.rename, calls.listFolders, calls.mergePreview, calls.merge, calls.toast]) {
    f.mockReset();
  }
  calls.rename.mockResolvedValue({ path: "renamed" });
  calls.listFolders.mockResolvedValue({ folders: ["other", "sub", "sub/inner"] });
  calls.mergePreview.mockResolvedValue({ files: 212, renamed: 3, copies: false });
  calls.merge.mockResolvedValue({ job_id: null });
});
afterEach(cleanup);

describe("Files", () => {
  it("lists the libraries as cards, with file counts, before one is opened", async () => {
    renderPage("/files");
    const card = await screen.findByRole("link", { name: /Shows/ });
    expect(card.getAttribute("href")).toBe("/files?lib=2");
    expect(card.textContent).toContain("5");
    expect(calls.catalogue).not.toHaveBeenCalled();
  });

  it("shows the open folder's own files and a card for each subfolder, and Recurse adds what is below", async () => {
    renderPage("/files?lib=1");
    expect(await screen.findByText("top.mp4")).toBeTruthy();
    expect(screen.queryByText("deep.mp4")).toBeNull();
    expect(screen.getByRole("link", { name: /sub/ })).toBeTruthy();
    expect(calls.catalogue).toHaveBeenCalledWith(1, "video");

    fireEvent.click(screen.getByRole("radio", { name: "Recurse" }));
    expect(await screen.findByText("deep.mp4")).toBeTruthy();
  });

  it("moves the picked files to originals after a confirmation, per library", async () => {
    renderPage("/files?lib=1");
    fireEvent.click(await screen.findByRole("button", { name: "Select top.mp4" }));
    fireEvent.click(await screen.findByRole("button", { name: /Delete/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Move" }));
    await waitFor(() => expect(calls.del).toHaveBeenCalledWith(10, [1]));
  });

  it("deletes one file from its menu and keeps the other picks", async () => {
    renderPage("/files?lib=1");
    fireEvent.click(await screen.findByRole("radio", { name: "Recurse" }));
    fireEvent.click(await screen.findByRole("button", { name: "Select deep.mp4" }));
    fireEvent.contextMenu(screen.getByText("top.mp4"));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    calls.catalogue.mockReturnValue(new Promise(() => {}));
    fireEvent.click(await screen.findByRole("button", { name: "Move" }));
    await waitFor(() => expect(screen.queryByText("top.mp4")).toBeNull());
    expect(calls.del).toHaveBeenCalledWith(10, [1]);
    expect(screen.getByText(/1 selected/)).toBeTruthy();
  });

  it("drops a pick that is no longer on screen", async () => {
    renderPage("/files?lib=1");
    fireEvent.click(await screen.findByRole("button", { name: "Select top.mp4" }));
    expect(screen.getByText(/1 selected/)).toBeTruthy();
    const sheet = await openViewOptions();
    fireEvent.change(within(sheet).getByLabelText("Filter by name…"), {
      target: { value: "zzz" },
    });
    closeViewOptions();
    await waitFor(() => expect(screen.queryByText(/selected/)).toBeNull());
  });
});

describe("Files folder actions", () => {
  async function openRename(name: string) {
    renderPage("/files?lib=1");
    fireEvent.click(await screen.findByRole("button", { name: "Rename sub" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("New name"), { target: { value: name } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Rename" }));
    return dialog;
  }

  async function openDestinations() {
    const select = await screen.findByRole("combobox", { name: "Merge into" });
    await waitFor(() => expect(select).toHaveProperty("disabled", false));
    fireEvent.keyDown(select, { key: "ArrowDown" });
  }

  async function pickDestination(name: string) {
    await openDestinations();
    fireEvent.click(await screen.findByRole("option", { name }));
  }

  it("offers rename and merge on a folder card", async () => {
    renderPage("/files?lib=1");
    expect(await screen.findByRole("button", { name: "Rename sub" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Merge sub into…" })).toBeTruthy();
  });

  it("renames a folder and reads the list again", async () => {
    await openRename("fresh");
    await waitFor(() => expect(calls.rename).toHaveBeenCalledWith(1, "sub", "fresh"));
    await waitFor(() => expect(calls.catalogue).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("offers to merge instead when the name is taken", async () => {
    calls.rename.mockRejectedValue(
      new Error('409: {"detail":"That name is already taken","code":"folder_exists"}'),
    );
    const dialog = await openRename("other");
    expect(await within(dialog).findByText("That name is already taken")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Merge instead" }));
    await waitFor(() => expect(calls.mergePreview).toHaveBeenCalledWith(1, "sub", "other"));
    expect(await screen.findByText("212 files will move")).toBeTruthy();
  });

  it("says what a merge will do and only merges on Merge", async () => {
    renderPage("/files?lib=1");
    fireEvent.click(await screen.findByRole("button", { name: "Merge sub into…" }));
    await openDestinations();
    // Neither the folder itself nor anything inside it.
    expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual(["other"]);
    fireEvent.click(screen.getByRole("option", { name: "other" }));
    expect(await screen.findByText("212 files will move")).toBeTruthy();
    expect(screen.getByText("3 will be renamed because the name is taken")).toBeTruthy();
    expect(screen.queryByText(/runs as a job/)).toBeNull();
    expect(calls.merge).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Merge" }));
    await waitFor(() => expect(calls.merge).toHaveBeenCalledWith(1, "sub", "other"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("links to Jobs when the merge has to copy", async () => {
    calls.mergePreview.mockResolvedValue({ files: 1, renamed: 0, copies: true });
    calls.merge.mockResolvedValue({ job_id: 7 });
    renderPage("/files?lib=1");
    fireEvent.click(await screen.findByRole("button", { name: "Merge sub into…" }));
    await pickDestination("other");
    expect(await screen.findByText(/runs as a job/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Merge" }));
    await waitFor(() =>
      expect(calls.toast).toHaveBeenCalledWith(
        expect.stringContaining("job"),
        expect.objectContaining({ action: expect.objectContaining({ label: "View job" }) }),
      ),
    );
  });

  it("shows the server's message when a merge is refused", async () => {
    calls.merge.mockRejectedValue(
      new Error('409: {"detail":"Something is working in this folder.","code":"folder_busy"}'),
    );
    renderPage("/files?lib=1");
    fireEvent.click(await screen.findByRole("button", { name: "Merge sub into…" }));
    await pickDestination("other");
    await screen.findByText("212 files will move");
    fireEvent.click(screen.getByRole("button", { name: "Merge" }));
    expect(await screen.findByText("Something is working in this folder.")).toBeTruthy();
  });
});
