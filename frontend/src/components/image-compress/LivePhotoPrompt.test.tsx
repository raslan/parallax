// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { LivePhotoPrompt } from "./LivePhotoPrompt";

afterEach(cleanup);

function setup(over: Partial<React.ComponentProps<typeof LivePhotoPrompt>> = {}) {
  const props = {
    count: 2,
    value: "keep_clip" as const,
    onChange: vi.fn(),
    keepClipDisabledReason: null,
    fellBack: false,
    ...over,
  };
  render(
    <TooltipProvider>
      <LivePhotoPrompt {...props} />
    </TooltipProvider>,
  );
  return props;
}

describe("LivePhotoPrompt", () => {
  it("offers the three choices with keep clip selected", () => {
    setup();
    expect(screen.getByText(/2 Live Photos selected/)).toBeDefined();
    expect(screen.getByRole("button", { name: /Keep the clip/ }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(screen.getByRole("button", { name: /Skip Live Photos/ })).toBeDefined();
    expect(screen.getByRole("button", { name: /Remove the motion/ })).toBeDefined();
  });

  it("reports the picked choice", () => {
    const { onChange } = setup();
    fireEvent.click(screen.getByRole("button", { name: /Remove the motion/ }));
    expect(onChange).toHaveBeenCalledWith("remove_motion");
  });

  it("disables keep clip and shows the reason", () => {
    const { onChange } = setup({
      value: "skip",
      keepClipDisabledReason: "Not available while Strip metadata is on.",
    });
    const keep = screen.getByRole("button", { name: /Keep the clip/ }) as HTMLButtonElement;
    expect(keep.disabled).toBe(true);
    fireEvent.click(keep);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText(/Not available while Strip metadata is on/)).toBeDefined();
  });

  it("says so when it fell back to skip", () => {
    setup({ value: "skip", keepClipDisabledReason: "Only JPEG results.", fellBack: true });
    expect(screen.getByText(/Switched to Skip Live Photos/)).toBeDefined();
  });
});
