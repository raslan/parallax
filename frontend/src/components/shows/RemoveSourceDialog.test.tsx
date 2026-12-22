// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { RemoveSourceDialog } from "./RemoveSourceDialog";
import type { ShowSource } from "@/types/shows";

afterEach(cleanup);

const source = { id: 3, title: "Part One" } as ShowSource;

const open = (preview = { videos: 4, files: 3 }) => {
  const onConfirm = vi.fn();
  render(
    <RemoveSourceDialog
      source={source}
      preview={preview}
      warning={null}
      onCancel={vi.fn()}
      onConfirm={onConfirm}
    />,
  );
  return onConfirm;
};

describe("RemoveSourceDialog", () => {
  it("keeps the videos by default", () => {
    const onConfirm = open();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(onConfirm).toHaveBeenCalledWith(false);
  });

  it("shows the counts and sends the delete choice", () => {
    const onConfirm = open();
    fireEvent.click(screen.getByText("Delete this source's videos"));
    expect(screen.getByText(/deletes 4 videos .*3 files/)).toBeTruthy();
    expect(screen.getByText(/nothing is renumbered/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove and delete videos" }));
    expect(onConfirm).toHaveBeenCalledWith(true);
  });

  it("says so when the count failed, blocks delete and still keeps", () => {
    const onConfirm = vi.fn();
    render(
      <RemoveSourceDialog
        source={source}
        preview={undefined}
        previewFailed
        warning={null}
        onCancel={vi.fn()}
        onConfirm={onConfirm}
      />,
    );
    fireEvent.click(screen.getByText("Delete this source's videos"));
    expect(screen.getByText(/could not be counted/)).toBeTruthy();
    const go = screen.getByRole("button", { name: "Remove and delete videos" });
    expect((go as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByText("Keep the videos"));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(onConfirm).toHaveBeenCalledWith(false);
  });

  it("waits for the count before it can delete", () => {
    const onConfirm = vi.fn();
    render(
      <RemoveSourceDialog
        source={source}
        preview={undefined}
        warning={null}
        onCancel={vi.fn()}
        onConfirm={onConfirm}
      />,
    );
    fireEvent.click(screen.getByText("Delete this source's videos"));
    const go = screen.getByRole("button", { name: "Remove and delete videos" });
    expect((go as HTMLButtonElement).disabled).toBe(true);
  });
});
