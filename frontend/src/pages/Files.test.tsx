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
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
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
