// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { qk } from "@/lib/api";
import { SectionSheet } from "./SectionSheet";

afterEach(cleanup);

const renderSheet = (
  sectionId: "videos" | "images" | "tools" | "settings" | null,
  onOpenChange = vi.fn(),
  onShowSettings = vi.fn(),
) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(qk.libraries(), [{ id: 1 }]);
  qc.setQueryData(qk.imageLibraries(), [{ id: 1 }]);
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/files"]}>
        <SectionSheet
          sectionId={sectionId}
          open={true}
          onOpenChange={onOpenChange}
          onShowSettings={onShowSettings}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return onOpenChange;
};

describe("SectionSheet", () => {
  it("lists the target section's pages plus Jobs and Settings", () => {
    renderSheet("images");
    expect(screen.getByRole("link", { name: /Upscale/ })).toBeDefined();
    expect(screen.getByRole("link", { name: /^Jobs$/ })).toBeDefined();
    expect(screen.getByRole("button", { name: /^Settings$/ })).toBeDefined();
    expect(screen.queryByRole("link", { name: /^Files$/ })).toBeNull();
  });

  it("heads the Tools pages with General and Download, and no other section", () => {
    renderSheet("tools");
    expect(screen.getByText("General")).toBeDefined();
    expect(screen.getByText("Download")).toBeDefined();
    expect(screen.getByRole("link", { name: /Custom Shows/ })).toBeDefined();
    cleanup();
    renderSheet("images");
    expect(screen.queryByText("General")).toBeNull();
    expect(screen.queryByText("Download")).toBeNull();
  });

  it("asks for the settings list instead of leaving the page", () => {
    const onShowSettings = vi.fn();
    const onOpenChange = renderSheet("images", vi.fn(), onShowSettings);
    fireEvent.click(screen.getByRole("button", { name: /^Settings$/ }));
    expect(onShowSettings).toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("lists the settings sections and closes on a pick", () => {
    const onOpenChange = renderSheet("settings");
    expect(screen.getByRole("link", { name: /^Jobs$/ })).toBeDefined();
    expect(screen.queryByRole("button", { name: /^Settings$/ })).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "Hardware" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("renders nothing navigable when sectionId is null", () => {
    renderSheet(null);
    expect(screen.queryByRole("link", { name: /Upscale/ })).toBeNull();
  });

  it("closes when a page link is clicked", () => {
    const onOpenChange = renderSheet("images");
    fireEvent.click(screen.getByRole("link", { name: /Upscale/ }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
