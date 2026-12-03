// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import type { ObsRoot } from "@/types/observatory";
import { ScanStatus } from "./ScanStatus";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

type State = Pick<ObsRoot, "lastScanAt" | "lastScanStatus" | "scanActive">;

function show(over: Partial<State>) {
  return render(
    <MemoryRouter>
      <ScanStatus root={{ lastScanAt: null, lastScanStatus: "ok", scanActive: false, ...over }} />
    </MemoryRouter>,
  );
}

describe("ScanStatus", () => {
  it.each([
    ["after a good scan", { lastScanAt: "2026-11-26T10:21:00" }],
    ["before any scan", { lastScanStatus: null }],
    ["while a scan runs", { lastScanStatus: "unavailable", scanActive: true }],
  ] as const)("draws nothing %s", (_when, over) => {
    expect(show(over).container.innerHTML).toBe("");
  });

  it("reads the server's timezone-less timestamp as UTC when it names the last update", () => {
    // The backend sends no zone: it is UTC, however far the browser's own clock is from it.
    vi.useFakeTimers({ now: new Date("2026-11-26T12:21:00Z"), toFake: ["Date"] });
    show({ lastScanAt: "2026-11-26T10:21:00", lastScanStatus: "unavailable" });
    expect(screen.getByRole("alert").textContent).toMatch(/last updated 2 hours ago/);
  });

  it("offers the libraries list when the folder changed", () => {
    show({ lastScanStatus: "root_changed" });
    expect(screen.getByRole("link", { name: "Manage libraries" }).getAttribute("href")).toBe(
      "/observatory/settings",
    );
  });

  it("has no button of its own: Rescan lives in the header", () => {
    show({ lastScanStatus: "unavailable" });
    expect(screen.queryByRole("button")).toBeNull();
  });
});
