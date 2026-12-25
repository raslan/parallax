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
  libraries: vi.fn(),
  stars: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: calls.toast, error: vi.fn() }),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    observatoryApi: {
      data: () => calls.stars() as unknown,
      matchFavorites: (paths: string[]) =>
        Promise.resolve({ favorites: paths.filter((p) => p.endsWith("/top.mp4")) }),
    },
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
      getLibraries: () => calls.libraries() as unknown,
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
  calls.stars.mockReset();
  calls.stars.mockResolvedValue({
    favorites: [{ path: "top.mp4", createdAt: "" }],
    aliases: [],
    covers: [],
  });
  calls.libraries.mockReset();
  calls.libraries.mockResolvedValue([
    { id: 10, name: "Movies", path: "/media/movies", file_count: 3 },
    { id: 20, name: "Shows", path: "/media/shows", file_count: 5 },
  ]);
  calls.rename.mockResolvedValue({ path: "renamed" });
  calls.listFolders.mockResolvedValue({ folders: ["other", "sub", "sub/inner"] });
  calls.mergePreview.mockResolvedValue({ files: 212, renamed: 3, copies: false });
  calls.merge.mockResolvedValue({ job_id: null });
});
afterEach(cleanup);

describe("Files", () => {
  it("does not say the filters hide everything while favorites load", async () => {
    calls.stars.mockReturnValue(new Promise(() => {}));
    renderPage("/files?lib=1");
    await screen.findByRole("link", { name: /sub/ });
    expect(screen.queryByText("No files match your filters.")).toBeNull();
  });

  it("marks an Observatory favorite on its card", async () => {
    renderPage("/files?lib=1");
    await screen.findByText("top.mp4");
    expect(screen.getAllByRole("img", { name: "Observatory favorite" })).toHaveLength(1);
  });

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

  it("warns when the single file deleted from its menu is a favorite", async () => {
    renderPage("/files?lib=1");
    fireEvent.contextMenu(await screen.findByText("top.mp4"));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    expect(
      await screen.findByText(/files staged for deletion are favorites in Observatory/),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(calls.del).not.toHaveBeenCalled();
  });

  it("shows the error with a retry when the libraries cannot be read", async () => {
    calls.libraries.mockRejectedValueOnce(new Error("no libraries"));
    renderPage("/files?lib=1");
    expect(await screen.findByText("no libraries")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("top.mp4")).toBeTruthy();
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

  it("finds a folder by name, and starts with an empty box inside it", async () => {
    calls.catalogue.mockResolvedValue([
      row(1, "top.mp4"),
      row(2, "sub/deep.mp4"),
      row(3, "b/c.mp4"),
    ]);
    renderPage("/files?lib=1");
    await screen.findByText("top.mp4");
    let sheet = await openViewOptions();
    fireEvent.change(within(sheet).getByLabelText("Filter by name…"), { target: { value: "SUB" } });
    closeViewOptions();
    expect(screen.queryByRole("link", { name: /^b/ })).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: /sub/ }));
    expect(await screen.findByText("deep.mp4")).toBeTruthy();
    sheet = await openViewOptions();
    expect(within(sheet).getByLabelText<HTMLInputElement>("Filter by name…").value).toBe("");
  });

  it("sorts from a list column's header, largest first", async () => {
    calls.catalogue.mockResolvedValue([
      { ...row(1, "a.mp4"), size: 5 },
      { ...row(2, "b.mp4"), size: 9 },
    ]);
    renderPage("/files?lib=1");
    await screen.findByText("a.mp4");
    const sheet = await openViewOptions();
    fireEvent.click(within(sheet).getByRole("button", { name: "List view" }));
    closeViewOptions();
    const names = () => screen.getAllByText(/^[ab]\.mp4$/).map((el) => el.textContent);
    expect(names()).toEqual(["a.mp4", "b.mp4"]);
    fireEvent.click(screen.getByRole("button", { name: "Sort by Size" }));
    expect(names()).toEqual(["b.mp4", "a.mp4"]);
    expect(screen.getByRole("button", { name: "Sort by Size, descending" })).toBeTruthy();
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

  it("offers no merge when a file has the name", async () => {
    calls.rename.mockRejectedValue(
      new Error('409: {"detail":"That name is already taken","code":"name_taken"}'),
    );
    const dialog = await openRename("other");
    expect(await within(dialog).findByText("That name is already taken")).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: "Merge instead" })).toBeNull();
  });

  it("says what a merge will do and only merges on Merge", async () => {
    renderPage("/files?lib=1");
    fireEvent.click(await screen.findByRole("button", { name: "Merge sub into…" }));
    await openDestinations();
    // Neither the folder itself nor anything inside it.
    expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual([
      "Movies (top folder)",
      "other",
    ]);
    expect(calls.mergePreview).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("option", { name: "other" }));
    expect(await screen.findByText("212 files will move")).toBeTruthy();
    expect(screen.getByText("3 will be renamed because the name is taken")).toBeTruthy();
    expect(screen.queryByText(/runs as a job/)).toBeNull();
    expect(calls.merge).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Merge" }));
    await waitFor(() => expect(calls.merge).toHaveBeenCalledWith(1, "sub", "other"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  async function openMergeDialog() {
    fireEvent.click(await screen.findByRole("button", { name: "Merge sub into…" }));
    return screen.findByRole("dialog");
  }

  const mergeButton = () => screen.getByRole("button", { name: "Merge" });

  function tryToClose(dialog: HTMLElement) {
    fireEvent.keyDown(dialog, { key: "Escape" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
  }

  it("merges into the library's top folder", async () => {
    renderPage("/files?lib=1");
    await openMergeDialog();
    await pickDestination("Movies (top folder)");
    await waitFor(() => expect(calls.mergePreview).toHaveBeenCalledWith(1, "sub", ""));
    await screen.findByText("212 files will move");
    fireEvent.click(mergeButton());
    await waitFor(() => expect(calls.merge).toHaveBeenCalledWith(1, "sub", ""));
  });

  it("stays open while a rename is on its way", async () => {
    calls.rename.mockReturnValue(new Promise(() => {}));
    const dialog = await openRename("fresh");
    await waitFor(() => expect(calls.rename).toHaveBeenCalled());
    tryToClose(dialog);
    expect(screen.queryByRole("dialog")).toBeTruthy();
  });

  it("stays open while a merge is on its way", async () => {
    calls.merge.mockReturnValue(new Promise(() => {}));
    renderPage("/files?lib=1");
    const dialog = await openMergeDialog();
    await pickDestination("other");
    await screen.findByText("212 files will move");
    fireEvent.click(mergeButton());
    await waitFor(() => expect(calls.merge).toHaveBeenCalled());
    tryToClose(dialog);
    expect(screen.queryByRole("dialog")).toBeTruthy();
  });

  it("does not merge on a preview kept from an earlier opening", async () => {
    renderPage("/files?lib=1");
    await openMergeDialog();
    await pickDestination("other");
    await screen.findByText("212 files will move");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    calls.mergePreview.mockReturnValue(new Promise(() => {}));
    await openMergeDialog();
    await pickDestination("other");
    expect(mergeButton()).toHaveProperty("disabled", true);
    expect(screen.queryByText("212 files will move")).toBeNull();
  });

  it("does not merge when the preview fails", async () => {
    calls.mergePreview.mockRejectedValue(new Error('400: {"detail":"Not possible"}'));
    renderPage("/files?lib=1");
    await openMergeDialog();
    await pickDestination("other");
    expect(await screen.findByText("Not possible")).toBeTruthy();
    expect(mergeButton()).toHaveProperty("disabled", true);
  });

  it("stops saying it is loading when the folders cannot be read", async () => {
    calls.listFolders.mockRejectedValue(new Error('404: {"detail":"Gone"}'));
    renderPage("/files?lib=1");
    await openMergeDialog();
    expect(await screen.findByText("Gone")).toBeTruthy();
    expect(screen.queryByText("Loading folders…")).toBeNull();
  });

  it("reads the files and libraries again after a failed rename", async () => {
    calls.rename.mockRejectedValue(new Error('400: {"detail":"Nope"}'));
    await openRename("fresh");
    await waitFor(() => expect(calls.catalogue).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(calls.libraries).toHaveBeenCalledTimes(2));
  });

  it("finds the folder to merge into whatever its letter case", async () => {
    calls.listFolders.mockResolvedValue({ folders: ["Other", "sub"] });
    calls.rename.mockRejectedValue(
      new Error('409: {"detail":"That name is already taken","code":"folder_exists"}'),
    );
    const dialog = await openRename("other");
    fireEvent.click(await within(dialog).findByRole("button", { name: "Merge instead" }));
    await waitFor(() => expect(calls.mergePreview).toHaveBeenCalledWith(1, "sub", "Other"));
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
