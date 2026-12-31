// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { act, render, screen, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Link, MemoryRouter } from "react-router";
import { qk } from "@/lib/api";
import { setSidebarCollapsed } from "@/hooks/useSidebarCollapsed";
import { Sidebar } from "./Sidebar";

afterEach(() => {
  cleanup();
  setSidebarCollapsed(false);
});

const rail = () => screen.getByRole("complementary");

const at = (path: string, { video = 1, image = 1 } = {}) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(
    qk.libraries(),
    Array.from({ length: video }, (_, i) => ({ id: i + 1 })),
  );
  qc.setQueryData(
    qk.imageLibraries(),
    Array.from({ length: image }, (_, i) => ({ id: i + 1 })),
  );
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Link to="/">go home</Link>
        <Link to="/files">go videos</Link>
        <Link to="/images">go images</Link>
        <Sidebar />
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

describe("Sidebar", () => {
  it("shows only the videos section items on a video route", () => {
    at("/files");
    expect(screen.getByRole("link", { name: /Compress/ })).toBeDefined();
    expect(screen.getByRole("link", { name: /Originals/ }).getAttribute("href")).toBe("/originals");
  });

  it("shows only the images section items on an image route", () => {
    at("/image-originals");
    expect(screen.getByRole("link", { name: /Originals/ }).getAttribute("href")).toBe(
      "/image-originals",
    );
  });

  it("lists the settings sections on Settings, marking only the open one", () => {
    at("/settings?tab=ai");
    expect(screen.getByRole("navigation", { name: "Settings sections" })).toBeDefined();
    expect(screen.queryByRole("link", { name: /Compress/ })).toBeNull();
    const open = screen.getAllByRole("link").filter((l) => l.getAttribute("aria-current"));
    expect(open.map((l) => l.textContent)).toEqual(["AI Models"]);
    expect(screen.getByRole("link", { name: "Libraries" }).getAttribute("href")).toBe(
      "/settings?tab=libraries",
    );
  });

  it("heads the Tools pages with General and Download, and no other section", () => {
    at("/downloads");
    expect(screen.getByText("General")).toBeDefined();
    expect(screen.getByText("Download")).toBeDefined();
    expect(screen.getByRole("link", { name: /Custom Shows/ }).getAttribute("href")).toBe(
      "/custom-shows",
    );
    cleanup();
    at("/files");
    expect(screen.queryByText("General")).toBeNull();
  });

  it("has no Jobs or Settings link", () => {
    at("/files");
    expect(screen.queryByRole("link", { name: /^Jobs$/ })).toBeNull();
    expect(screen.queryByRole("link", { name: /^Settings$/ })).toBeNull();
  });

  it("collapses to just Files when there are no libraries of that type", () => {
    at("/files", { video: 0 });
    expect(screen.getByRole("link", { name: /Files/ })).toBeDefined();
    expect(screen.queryByRole("link", { name: /Libraries/ })).toBeNull();
    expect(screen.queryByRole("link", { name: /Compress/ })).toBeNull();
  });

  it("narrows to icons that keep their names, and stays that way", () => {
    at("/files");
    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    const expand = () => screen.getByRole("button", { name: "Expand sidebar" });
    expect(expand().getAttribute("aria-expanded")).toBe("false");
    expect(rail().dataset.wide).toBe("false");
    expect(screen.getByRole("link", { name: "Compress" }).getAttribute("href")).toBe("/compress");
    cleanup();
    at("/settings?tab=ai");
    expect(screen.getByRole("link", { name: "AI Models" }).getAttribute("aria-current")).toBe(
      "page",
    );
    fireEvent.click(expand());
    cleanup();
    at("/files");
    expect(screen.getByRole("button", { name: "Collapse sidebar" })).toBeDefined();
  });

  it("opens over the page while the mouse rests on it, not for a finger, and stays narrow", () => {
    vi.useFakeTimers();
    at("/files");
    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
    fireEvent.pointerEnter(rail(), { pointerType: "touch" });
    wait(1000);
    expect(rail().dataset.wide).toBe("false");
    fireEvent.pointerEnter(rail(), { pointerType: "mouse" });
    expect(rail().dataset.wide).toBe("false");
    wait(1000);
    expect(rail().dataset.wide).toBe("true");
    expect(screen.getByRole("button", { name: "Expand sidebar" })).toBeDefined();
    fireEvent.pointerLeave(rail(), { pointerType: "mouse" });
    wait(1000);
    expect(rail().dataset.wide).toBe("false");
    vi.useRealTimers();
  });

  it("names the open area beside its button", () => {
    at("/image-compress");
    expect(rail().textContent).toMatch(/^Images/);
    cleanup();
    at("/settings");
    expect(rail().textContent).toMatch(/^Settings/);
  });

  it("closes at once when collapsed, though the mouse is still on it", () => {
    vi.useFakeTimers();
    at("/files");
    fireEvent.pointerEnter(rail(), { pointerType: "mouse" });
    act(() => void vi.advanceTimersByTime(1000));
    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    act(() => void vi.advanceTimersByTime(1000));
    expect(rail().dataset.wide).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "Expand sidebar" }));
    expect(rail().dataset.wide).toBe("true");
    vi.useRealTimers();
  });

  it("opens and stays open for another area, not for another page of the same one", () => {
    at("/files");
    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    fireEvent.click(screen.getByRole("link", { name: "Compress" }));
    expect(rail().dataset.wide).toBe("false");
    fireEvent.click(screen.getByRole("link", { name: "go home" }));
    fireEvent.click(screen.getByRole("link", { name: "go videos" }));
    expect(rail().dataset.wide).toBe("false");
    fireEvent.click(screen.getByRole("link", { name: "go images" }));
    expect(rail().dataset.wide).toBe("true");
    expect(screen.getByRole("button", { name: "Collapse sidebar" })).toBeDefined();
  });
});
