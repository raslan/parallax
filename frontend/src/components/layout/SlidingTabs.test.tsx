// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { Film, Music } from "lucide-react";
import { SlidingTabs } from "./SlidingTabs";

const tabs = [
  { id: "a", label: "Alpha", to: "/a", icon: Film },
  { id: "b", label: "Beta", to: "/b", icon: Music },
];

const show = (activeId: string | null, extra: { iconOnlyBelowLg?: boolean; label?: string } = {}) =>
  render(
    <MemoryRouter>
      <SlidingTabs tabs={tabs} activeId={activeId} {...extra} />
    </MemoryRouter>,
  );

afterEach(cleanup);

const highlight = (c: HTMLElement) => c.querySelector<HTMLElement>("span[aria-hidden]")!;

describe("SlidingTabs", () => {
  it("marks the active tab and slides the highlight under it", () => {
    const { container } = show("b");
    expect(screen.getByText("Beta").closest("a")?.getAttribute("aria-current")).toBe("page");
    expect(screen.getByText("Alpha").closest("a")?.hasAttribute("aria-current")).toBe(false);
    expect(highlight(container).style.transform).toBe("translateX(100%)");
    expect(highlight(container).style.width).toBe("50%");
    expect(highlight(container).style.opacity).toBe("1");
  });

  it("fades the highlight out when no tab is active", () => {
    const { container } = show(null);
    expect(highlight(container).style.opacity).toBe("0");
    expect(container.querySelectorAll("[aria-current]").length).toBe(0);
  });

  it("keeps the labels visible by default, and names each link when it hides them", () => {
    show("a");
    expect(screen.getByText("Alpha").className).not.toContain("hidden");
    expect(screen.getByText("Alpha").closest("a")?.hasAttribute("aria-label")).toBe(false);
    cleanup();
    show("a", { iconOnlyBelowLg: true });
    expect(screen.getByText("Alpha").className).toContain("hidden lg:inline");
    expect(screen.getByRole("link", { name: "Alpha" })).toBeTruthy();
  });

  it("names the nav landmark when asked", () => {
    show("a", { label: "Observatory tabs" });
    expect(screen.getByRole("navigation", { name: "Observatory tabs" })).toBeTruthy();
  });
});
