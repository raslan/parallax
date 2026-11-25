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

  it("ties the disabled reason, and the option's hint, to the disabled option", () => {
    setup({ value: "skip", keepClipDisabledReason: "Needs a JPEG result." });
    const keep = screen.getByRole("button", { name: /Keep the clip/ });
    const note = document.getElementById(keep.getAttribute("aria-describedby") ?? "");
    expect(note?.textContent).toContain("Needs a JPEG result.");
  });

  it("describes only the active choice after falling back to skip", () => {
    setup({ value: "skip", keepClipDisabledReason: "Only JPEG results.", fellBack: true });
    expect(screen.getByText(/left exactly as they are and are not compressed/)).toBeDefined();
    expect(screen.queryByText(/still a Live Photo/)).toBeNull();
  });

  it("describes keep clip and remove motion when active", () => {
    setup();
    expect(screen.getByText(/still a Live Photo/)).toBeDefined();
    cleanup();
    setup({ value: "remove_motion" });
    expect(screen.queryByText(/still a Live Photo/)).toBeNull();
    expect(screen.getByText(/its clip is moved with the original/)).toBeDefined();
  });

  it("has no description on keep clip while it is allowed", () => {
    setup();
    expect(
      screen.getByRole("button", { name: /Keep the clip/ }).getAttribute("aria-describedby"),
    ).toBeNull();
  });

  it("says so when it fell back to skip", () => {
    setup({ value: "skip", keepClipDisabledReason: "Only JPEG results.", fellBack: true });
    expect(screen.getByText(/Switched to Skip Live Photos/)).toBeDefined();
  });

  it("keeps saying so after the reason is gone, because the choice stays on skip", () => {
    setup({ value: "skip", keepClipDisabledReason: null, fellBack: true });
    expect(screen.getByText(/Switched to Skip Live Photos/)).toBeDefined();
    const keep = screen.getByRole("button", { name: /Keep the clip/ }) as HTMLButtonElement;
    expect(keep.disabled).toBe(false);
  });
});
