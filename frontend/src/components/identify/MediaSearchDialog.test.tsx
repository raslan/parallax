// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MediaSearchDialog } from "./MediaSearchDialog";

vi.mock("@/lib/api", () => ({ api: { identifySearch: vi.fn() } }));

afterEach(cleanup);

describe("MediaSearchDialog", () => {
  // On a phone the dialog leaves little backdrop to tap and there is no Escape key.
  it("has a close button", () => {
    const onOpenChange = vi.fn();
    render(
      <MediaSearchDialog
        open
        onOpenChange={onOpenChange}
        mediaType="tv"
        onMediaTypeChange={vi.fn()}
        initialQuery=""
        selectedId={null}
        onPick={vi.fn()}
      />,
    );
    // `ui/dialog` renders the close button first and unnamed.
    const body = screen.getByRole("heading").parentElement!.parentElement!;
    fireEvent.click(body.querySelector(":scope > button:first-child")!);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
