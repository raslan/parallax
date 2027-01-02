// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, api: { ...actual.api, changeShowFolder: vi.fn() } };
});
vi.mock("@/components/folder-picker/DiskFolderPicker", () => ({
  DiskFolderPicker: ({
    onSelect,
    initialPath,
  }: {
    onSelect: (p: string) => void;
    initialPath: string;
  }) => (
    <button type="button" onClick={() => onSelect("/media/new")}>
      pick from {initialPath}
    </button>
  ),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { ChangeFolderDialog } from "./ChangeFolderDialog";
import { FolderMoveProgress } from "./FolderMoveProgress";
import { useShowFolderChange } from "@/hooks/useShowFolderChange";
import { api } from "@/lib/api";
import type { Show, ShowFolderChange, ShowFolderMove } from "@/types/shows";

const plan: ShowFolderChange = {
  old_folder: "/shows/Alpha",
  new_folder: "/media/new/Alpha",
  refusal: null,
  started: false,
  files: 12,
  size: 2048,
  untracked_files: 1,
  untracked: ["mine/notes.txt"],
  same_drive: false,
  free: 4096,
  episodes: 0,
  found: 0,
  missing: [],
};

function Harness() {
  const change = useShowFolderChange(4, { folder: "/shows/Alpha" } as Show);
  return (
    <>
      <button type="button" onClick={change.start}>
        open
      </button>
      <ChangeFolderDialog {...change.dialog} />
    </>
  );
}

async function pickFolder() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <Harness />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText("open"));
  fireEvent.click(await screen.findByText("pick from /shows"));
}

beforeEach(() => {
  vi.mocked(api.changeShowFolder).mockResolvedValue(plan);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ChangeFolderDialog", () => {
  it("shows both paths and what would move, and moves only when confirmed", async () => {
    await pickFolder();
    expect(await screen.findByText("/media/new/Alpha")).toBeTruthy();
    expect(screen.getByText("/shows/Alpha")).toBeTruthy();
    expect(screen.getByText(/12 files \(2.*move there.*4.*free/)).toBeTruthy();
    const own = screen.getByRole("list", { name: "Your own files" });
    expect(within(own).getByText("mine/notes.txt")).toBeTruthy();
    expect(vi.mocked(api.changeShowFolder).mock.calls).toEqual([[4, "/media/new", true, true]]);

    fireEvent.click(screen.getByRole("button", { name: "Move the show" }));
    await waitFor(() =>
      expect(api.changeShowFolder).toHaveBeenLastCalledWith(4, "/media/new", true),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("warns which episodes are not in a folder the files should already be in", async () => {
    await pickFolder();
    await screen.findByText("/media/new/Alpha");
    vi.mocked(api.changeShowFolder).mockResolvedValue({
      ...plan,
      episodes: 3,
      found: 2,
      missing: ["Lost one"],
    });
    fireEvent.click(screen.getByRole("radio", { name: "The files are already there" }));
    const warning = await screen.findByRole("alert");
    expect(warning.textContent).toContain("Only 2 of 3 episodes were found there.");
    expect(warning.textContent).toContain("Lost one");
    expect(screen.getByText(/still in the old folder/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Use this folder" }));
    await waitFor(() =>
      expect(api.changeShowFolder).toHaveBeenLastCalledWith(4, "/media/new", false),
    );
  });

  it("gives the reason when it cannot be done, and blocks confirming", async () => {
    vi.mocked(api.changeShowFolder).mockResolvedValue({ ...plan, refusal: "Not enough space." });
    await pickFolder();
    expect((await screen.findByRole("alert")).textContent).toBe("Not enough space.");
    expect(screen.getByRole("button", { name: "Move the show" }).hasAttribute("disabled")).toBe(
      true,
    );
  });
});

describe("FolderMoveProgress", () => {
  const move: ShowFolderMove = {
    old: "/shows/Alpha",
    new: "/media/new/Alpha",
    active: true,
    phase: "copying",
    files: 10,
    files_done: 4,
    size: 200,
    size_done: 50,
    error: null,
    left: [],
    left_files: 0,
    cancelling: false,
  };
  const onCancel = vi.fn();

  it("shows how far a copy is", () => {
    render(<FolderMoveProgress onCancel={onCancel} move={move} />);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("25");
    expect(screen.getByText(/4 of 10 files/)).toBeTruthy();
  });

  it("can be cancelled while it copies, once", () => {
    const at = (change: Partial<ShowFolderMove>) => (
      <FolderMoveProgress onCancel={onCancel} move={{ ...move, ...change }} />
    );
    const { rerender } = render(at({}));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledOnce();
    rerender(at({ cancelling: true }));
    expect(screen.getByText("Cancelling and removing what was copied")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    rerender(at({ phase: "finishing" }));
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says why a move failed and names files that stayed, and is silent otherwise", () => {
    const done = { ...move, active: false };
    const { container, rerender } = render(<FolderMoveProgress onCancel={onCancel} move={done} />);
    expect(container.textContent).toBe("");
    rerender(
      <FolderMoveProgress onCancel={onCancel} move={{ ...done, error: "The move failed." }} />,
    );
    expect(screen.getByRole("alert").textContent).toBe("The move failed.");
    rerender(
      <FolderMoveProgress onCancel={onCancel} move={{ ...done, left: ["a.txt"], left_files: 2 }} />,
    );
    expect(screen.getByRole("status").textContent).toContain("2 files stayed");
    expect(screen.getByText("a.txt")).toBeTruthy();
    expect(screen.getByText("and 1 more")).toBeTruthy();
  });
});
