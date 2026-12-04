// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Home } from "@/pages/Home";

const device = vi.hoisted(() => ({ desktop: true }));
vi.mock("@/hooks/useIsDesktop", () => ({ useIsDesktop: () => device.desktop }));

// Never answered: the order of the panels does not wait for numbers.
vi.mock("@/lib/api", async (original) => {
  const pending = () => new Promise<never>(() => {});
  return {
    ...(await original<typeof import("@/lib/api")>()),
    api: { getJobs: pending, getLibraries: pending },
    imageApi: { listLibraries: pending },
    audioLibrariesApi: { listLibraries: pending },
    statsApi: { summary: pending, timeseries: pending, breakdown: pending },
  };
});

afterEach(cleanup);

const headings = () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <Home />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return screen.getAllByRole("heading").map((h) => h.textContent);
};

describe("Home panel order", () => {
  it("keeps Right now in the right column on desktop", () => {
    device.desktop = true;
    expect(headings()).toEqual(["Home", "Start something", "Right now", "Activity, last 26 weeks"]);
  });

  it("puts Right now directly under the header on a phone, once", () => {
    device.desktop = false;
    expect(headings()).toEqual(["Home", "Right now", "Start something", "Activity, last 26 weeks"]);
  });
});
