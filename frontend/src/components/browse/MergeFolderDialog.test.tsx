// @vitest-environment jsdom
import type { ComponentProps } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { stubLayout } from "@/test-layout";
import { MergeFolderDialog } from "./MergeFolderDialog";

beforeAll(() => stubLayout());
afterEach(cleanup);

const PREVIEW = { files: 3, renamed: 1, copies: true };

function open(props: Partial<ComponentProps<typeof MergeFolderDialog>> = {}) {
  const all = {
    name: "Talks",
    topName: "Recordings",
    folders: ["Notes", "Talks", "Talks/2024"],
    source: "Talks",
    blocked: (p: string) => (p === "Talks" ? "This is the folder being merged" : undefined),
    dest: null,
    onDest: vi.fn(),
    preview: undefined,
    loading: false,
    onSubmit: vi.fn(async () => {}),
    onClose: vi.fn(),
    ...props,
  };
  render(<MergeFolderDialog {...all} />);
  return all;
}

const merge = () => screen.getByRole<HTMLButtonElement>("button", { name: "Merge" });

describe("MergeFolderDialog", () => {
  it("offers the top folder as an empty path", () => {
    const { onDest } = open();
    fireEvent.click(screen.getByRole("treeitem", { name: "Recordings (top folder)" }));
    expect(onDest).toHaveBeenCalledWith("");
  });

  it("opens where the folder being merged is, with nothing chosen", () => {
    open({ source: "Talks/2024" });
    expect(screen.getByRole("treeitem", { name: "2024" })).toBeTruthy();
    expect(screen.getByText("No folder chosen")).toBeTruthy();
  });

  it("finds a folder by name", () => {
    const { onDest } = open();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "not" } });
    fireEvent.click(screen.getByRole("treeitem", { name: "Notes" }));
    expect(onDest).toHaveBeenCalledWith("Notes");
  });

  it("does not offer the folder being merged", () => {
    const { onDest } = open();
    fireEvent.click(screen.getByRole("treeitem", { name: "Talks" }));
    expect(onDest).not.toHaveBeenCalled();
    expect(screen.getByText("This is the folder being merged")).toBeTruthy();
  });

  it("merges only once the preview is in", () => {
    open({ dest: "Notes" });
    expect(merge().disabled).toBe(true);
    cleanup();
    const { onSubmit } = open({ dest: "Notes", preview: PREVIEW });
    expect(screen.getByText("3 files will move")).toBeTruthy();
    expect(screen.getByText("1 will be renamed because the name is taken")).toBeTruthy();
    expect(screen.getByText(/^This runs as a job/)).toBeTruthy();
    fireEvent.click(merge());
    expect(onSubmit).toHaveBeenCalled();
  });

  it("shows why the folders could not be read", () => {
    open({ folders: undefined, loadError: "That folder does not exist" });
    expect(screen.getByText("That folder does not exist")).toBeTruthy();
    expect(screen.queryByRole("tree")).toBeNull();
  });
});
