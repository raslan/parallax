// @vitest-environment jsdom
import { useState, type ComponentProps } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { stubLayout } from "@/test-layout";
import { MoveToFolderDialog } from "./MoveToFolderDialog";

beforeAll(() => stubLayout());
afterEach(cleanup);

const FOLDERS = ["/m/rec/Notes", "/m/rec/Talks", "/m/rec/Talks/Spring"];

function Harness(props: Partial<ComponentProps<typeof MoveToFolderDialog>>) {
  const [dest, setDest] = useState("/m/rec/Talks/Spring");
  return (
    <MoveToFolderDialog
      open
      onOpenChange={() => {}}
      summary="2 files"
      currentPath="/m/rec/Talks/Spring"
      root="/m/rec"
      folders={FOLDERS}
      dest={dest}
      onDest={setDest}
      onSubmit={async () => {}}
      {...props}
    />
  );
}

const moveHere = () => screen.getByRole<HTMLButtonElement>("button", { name: "Move here" });
const search = (text: string) =>
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: text } });

describe("MoveToFolderDialog", () => {
  it("opens at the files' own folder, which cannot be the destination", () => {
    render(<Harness />);
    expect(screen.getByRole("treeitem", { name: "Spring" }).getAttribute("aria-disabled")).toBe(
      "true",
    );
    expect(screen.getByText("The files are already here")).toBeTruthy();
    expect(moveHere().disabled).toBe(true);
  });

  it("moves into a folder found by name", async () => {
    const onSubmit = vi.fn(async () => {});
    const onOpenChange = vi.fn();
    render(<Harness onSubmit={onSubmit} onOpenChange={onOpenChange} />);
    search("not");
    fireEvent.click(screen.getByRole("treeitem", { name: "Notes" }));
    fireEvent.click(moveHere());
    expect(onSubmit).toHaveBeenCalledWith("/m/rec/Notes");
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it("can move into the top folder", () => {
    const onSubmit = vi.fn(async () => {});
    render(<Harness onSubmit={onSubmit} />);
    fireEvent.click(screen.getByRole("treeitem", { name: "rec" }));
    fireEvent.click(moveHere());
    expect(onSubmit).toHaveBeenCalledWith("/m/rec");
  });

  it("shows no real names when they are hidden, and still searches", () => {
    render(<Harness redact />);
    expect(document.body.innerHTML).not.toMatch(/Notes|Talks|Spring|\brec\b/);
    search("not");
    expect(screen.getAllByRole("treeitem")).toHaveLength(1);
    expect(document.body.innerHTML).not.toMatch(/Notes|Talks|Spring|\brec\b/);
  });

  it("stays open with the reason when the move fails", async () => {
    const onOpenChange = vi.fn();
    render(
      <Harness
        onOpenChange={onOpenChange}
        onSubmit={async () => {
          throw new Error("Disk full");
        }}
      />,
    );
    fireEvent.click(screen.getByRole("treeitem", { name: "Notes" }));
    fireEvent.click(moveHere());
    expect(await screen.findByText("Disk full")).toBeTruthy();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("says when the shown folders could not be read again", () => {
    render(<Harness loadError="Folder not found" />);
    expect(screen.getByRole("tree")).toBeTruthy();
    expect(screen.getByText("Folder not found")).toBeTruthy();
  });

  it("shows why the folders could not be read", () => {
    render(<Harness root={undefined} folders={undefined} loadError="Folder not found" />);
    expect(screen.getByText("Folder not found")).toBeTruthy();
    expect(moveHere().disabled).toBe(true);
  });
});
