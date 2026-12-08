// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MediaSearchDialog } from "./MediaSearchDialog";

vi.mock("@/lib/api", () => ({ api: { identifySearch: vi.fn() } }));

afterEach(cleanup);

describe("MediaSearchDialog", () => {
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
    const body = screen.getByRole("heading").parentElement!.parentElement!;
    fireEvent.click(body.querySelector(":scope > button:first-child")!);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
