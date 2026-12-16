// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { api } from "@/lib/api";
import { LibraryCheckCard } from "./LibraryCheckCard";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.hasPointerCapture = () => false;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function open(minutes: number) {
  vi.spyOn(api, "getSettings").mockResolvedValue({ library_check_minutes: minutes } as never);
  const update = vi.spyOn(api, "updateSettings").mockResolvedValue({} as never);
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <LibraryCheckCard />
    </QueryClientProvider>,
  );
  return update;
}

describe("LibraryCheckCard", () => {
  it("shows the stored interval", async () => {
    open(60);
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "Library check" }).textContent).toBe(
        "Every hour",
      ),
    );
  });

  it("saves the interval that is picked", async () => {
    const update = open(60);
    const box = await screen.findByRole("combobox", { name: "Library check" });
    await waitFor(() => expect(box.textContent).toBe("Every hour"));

    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("option", { name: "Every 15 minutes" }));

    await waitFor(() => expect(update).toHaveBeenCalledWith({ library_check_minutes: 15 }));
  });

  it("lists an interval that was set some other way, in its place", async () => {
    open(30);
    const box = await screen.findByRole("combobox", { name: "Library check" });
    await waitFor(() => expect(box.textContent).toBe("Every 30 minutes"));
  });
});
