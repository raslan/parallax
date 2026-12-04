// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const images = vi.hoisted(() =>
  [1, 2].map((id) => ({
    id,
    filename: `${id}.jpg`,
    size: 10,
    scanned_at: null,
    detections: [{ id, label: "FEET_EXPOSED", confidence: 0.81 }],
  })),
);

const device = vi.hoisted(() => ({ hoverless: false }));
vi.mock("@/hooks/useMediaQuery", () => ({
  useMediaQuery: (q: string) => q === "(hover: none)" && device.hoverless,
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    imageApi: {
      ...actual.imageApi,
      listImages: vi.fn().mockResolvedValue({ items: images, total: 2 }),
      quarantineBulk: vi.fn().mockResolvedValue({}),
    },
  };
});

import { MemoryRouter } from "react-router";
import { ContentReview } from "./ContentReview";
import { ConfirmProvider } from "@/components/ConfirmProvider";
import { imageApi } from "@/lib/api";

afterEach(cleanup);

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ConfirmProvider>
        <MemoryRouter>
          <ContentReview />
        </MemoryRouter>
      </ConfirmProvider>
    </QueryClientProvider>,
  );
}

describe("ContentReview quarantine", () => {
  it("quarantines only after a confirm", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "All" }));
    fireEvent.click(screen.getByRole("button", { name: "Quarantine 2" }));
    expect(await screen.findByText("Quarantine 2 images (20.0 B)?")).toBeTruthy();
    expect(imageApi.quarantineBulk).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Quarantine" }));
    await waitFor(() => expect(imageApi.quarantineBulk).toHaveBeenCalledWith([1, 2]));
  });
});

describe("ContentReview selection", () => {
  it("selects all and none with the toolbar's links, quarantine shown only with a selection", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "All" }));
    expect(screen.getByRole("button", { name: "Quarantine 2" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "None" }));
    expect(screen.queryByRole("button", { name: /^Quarantine/ })).toBeNull();
  });
});

describe("ContentReview detections without hover", () => {
  it("lists them in the viewer the tile opens, since the count badge cannot be hovered", async () => {
    device.hoverless = true;
    renderPage();
    fireEvent.click(await screen.findByAltText("1.jpg"));
    expect(screen.getByText("feet exposed 81%")).toBeTruthy();
  });

  it("leaves the viewer as it was with a mouse", async () => {
    device.hoverless = false;
    renderPage();
    fireEvent.click(await screen.findByAltText("1.jpg"));
    expect(screen.queryByText("feet exposed 81%")).toBeNull();
  });
});
