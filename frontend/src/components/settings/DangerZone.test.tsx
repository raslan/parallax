// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import { ConfirmProvider } from "@/components/ConfirmProvider";
import { api } from "@/lib/api";
import { DangerZone } from "./DangerZone";

vi.mock("@/lib/api", () => ({ api: { purgeLibraryData: vi.fn() } }));
const purge = vi.mocked(api.purgeLibraryData);

afterEach(() => {
  cleanup();
  purge.mockReset();
});

const open = async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ConfirmProvider>
        <MemoryRouter initialEntries={["/settings"]}>
          <Routes>
            <Route path="/settings" element={<DangerZone />} />
            <Route path="/libraries" element={<p>the libraries page</p>} />
          </Routes>
        </MemoryRouter>
      </ConfirmProvider>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Purge" }));
  return screen.findByRole("alertdialog", { name: "Purge all library data?" });
};

describe("Danger Zone", () => {
  it("asks first, and cancelling purges nothing", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(purge).not.toHaveBeenCalled();
  });

  it("purges and goes to Libraries once confirmed", async () => {
    purge.mockResolvedValue(undefined as never);
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Yes, purge everything" }));
    expect(await screen.findByText("the libraries page")).toBeTruthy();
    expect(purge).toHaveBeenCalledTimes(1);
  });

  it("says so in the card when the purge fails", async () => {
    purge.mockRejectedValue(new Error("500"));
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Yes, purge everything" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Purge failed");
  });
});
