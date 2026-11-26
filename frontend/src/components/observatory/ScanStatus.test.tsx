// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { ScanStatus } from "./ScanStatus";

afterEach(cleanup);

const noop = () => {};

function show(lastScanAt: string | null) {
  render(
    <ScanStatus
      state={{ lastScanAt, lastScanStatus: "ok" }}
      scanning={false}
      progress={null}
      rescanPending={false}
      onRescan={noop}
      onChooseFolder={noop}
    />,
  );
}

describe("ScanStatus", () => {
  it("reads the server's timezone-less timestamp as UTC", () => {
    // The backend sends "2026-11-26T12:20:22" with no zone: it is UTC, however far the
    // browser's own clock is from it.
    vi.useFakeTimers({ now: new Date("2026-11-26T12:21:00Z"), toFake: ["Date"] });
    try {
      show("2026-11-26T12:20:22.772882");
      expect(screen.getByText(/^Updated/).textContent).toBe("Updated now");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("ScanStatus unavailable", () => {
  it("names when the data was last updated", () => {
    vi.useFakeTimers({ now: new Date("2026-11-26T12:21:00Z"), toFake: ["Date"] });
    try {
      render(
        <ScanStatus
          state={{ lastScanAt: "2026-11-26T10:21:00", lastScanStatus: "unavailable" }}
          scanning={false}
          progress={null}
          rescanPending={false}
          onRescan={noop}
          onChooseFolder={noop}
        />,
      );
      expect(screen.getByRole("alert").textContent).toMatch(/last updated 2 hours ago/);
    } finally {
      vi.useRealTimers();
    }
  });
});
