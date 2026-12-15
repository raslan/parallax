// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { BottomBar } from "./BottomBar";

afterEach(cleanup);

const at = (path: string, onOpenSection = vi.fn()) => {
  render(
    <MemoryRouter initialEntries={[path]}>
      <BottomBar onOpenSection={onOpenSection} />
    </MemoryRouter>,
  );
  return onOpenSection;
};

describe("BottomBar", () => {
  it("renders one button per section", () => {
    at("/files");
    for (const label of ["Tools", "Videos", "Images"]) {
      expect(screen.getByRole("button", { name: label })).toBeDefined();
    }
  });

  it("marks the active section from the current route", () => {
    at("/image-quarantined");
    expect(screen.getByRole("button", { name: "Images" }).getAttribute("data-active")).toBe("true");
    expect(screen.getByRole("button", { name: "Videos" }).getAttribute("data-active")).toBe(
      "false",
    );
  });

  it("ends with a link across to Observatory, set apart by a divider", () => {
    at("/files");
    const link = screen.getByRole("link", { name: "Observatory" });
    expect(link.getAttribute("href")).toBe("/observatory");
    const items = screen.getByRole("navigation").children;
    expect(items).toHaveLength(5);
    expect(items[4]).toBe(link);
    expect(link.classList.contains("border-l")).toBe(true);
    expect(link.querySelector("svg text")?.textContent).toBe("O");
  });

  it("calls onOpenSection with the section id on click (never navigates)", () => {
    const spy = at("/files");
    fireEvent.click(screen.getByRole("button", { name: "Images" }));
    expect(spy).toHaveBeenCalledWith("images");
  });
});
