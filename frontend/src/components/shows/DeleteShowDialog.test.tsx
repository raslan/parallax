// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DeleteShowDialog } from "./DeleteShowDialog";

afterEach(cleanup);

const open = (preview = { videos: 4, files: 3, folder_stays: false }) => {
  const onConfirm = vi.fn();
  render(
    <DeleteShowDialog
      open
      name="Alpha"
      preview={preview}
      warning={null}
      onCancel={vi.fn()}
      onConfirm={onConfirm}
    />,
  );
  return onConfirm;
};

describe("DeleteShowDialog", () => {
  it("keeps the files by default", () => {
    const onConfirm = open();
    expect(screen.getByText(/Every file stays where it is/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Delete show" }));
    expect(onConfirm).toHaveBeenCalledWith(false);
  });

  it("shows the counts and sends the delete choice", () => {
    const onConfirm = open();
    fireEvent.click(screen.getByText("Delete the files too"));
    expect(screen.getByText(/deletes 4 videos .*3 files/)).toBeTruthy();
    expect(screen.getByText(/folder is removed too/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Delete show and files" }));
    expect(onConfirm).toHaveBeenCalledWith(true);
  });

  it("says when the folder stays because it holds other files", () => {
    open({ videos: 1, files: 1, folder_stays: true });
    fireEvent.click(screen.getByText("Delete the files too"));
    expect(screen.getByText(/holds other files .* stay/)).toBeTruthy();
  });

  it("blocks the file delete until counted, and when the count failed", () => {
    render(
      <DeleteShowDialog
        open
        name="Alpha"
        preview={undefined}
        previewFailed
        warning={null}
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByText("Delete the files too"));
    expect(screen.getByText(/could not be counted/)).toBeTruthy();
    const go = screen.getByRole("button", { name: "Delete show and files" });
    expect((go as HTMLButtonElement).disabled).toBe(true);
  });
});
