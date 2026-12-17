// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { api } from "@/lib/api";
import { DownloadsTab } from "./DownloadsTab";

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
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function open() {
  vi.spyOn(api, "getSettings").mockResolvedValue({
    download_dir: "/d",
    max_concurrent_downloads: 2,
    shows_concurrent_downloads: 3,
    shows_delay_seconds: 20,
    shows_delay_jitter_seconds: 5,
    ytdlp_channel: "stable",
  } as never);
  vi.spyOn(api, "ytdlpInfo").mockResolvedValue({ installed: false } as never);
  vi.spyOn(api, "toolUpdates").mockResolvedValue({ tools: [] } as never);
  const update = vi.spyOn(api, "updateSettings").mockResolvedValue({} as never);
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <DownloadsTab />
    </QueryClientProvider>,
  );
  return update;
}

describe("Custom Shows pacing settings", () => {
  it("shows the stored values", async () => {
    open();
    const wait = (await screen.findByLabelText(
      "Wait between videos (seconds)",
    )) as HTMLInputElement;
    await waitFor(() => expect(wait.value).toBe("20"));
    expect((screen.getByLabelText("Add up to (random) seconds") as HTMLInputElement).value).toBe(
      "5",
    );
    expect(screen.getByRole("radio", { name: "3" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("radio", { name: "Same as Downloads" })).toBeTruthy();
  });

  it("saves the changed values", async () => {
    const update = open();
    const wait = await screen.findByLabelText("Wait between videos (seconds)");
    await waitFor(() => expect((wait as HTMLInputElement).value).toBe("20"));
    fireEvent.change(wait, { target: { value: "45" } });
    fireEvent.click(screen.getByRole("radio", { name: "Same as Downloads" }));
    fireEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(update).toHaveBeenCalled());
    expect(update.mock.calls[0]![0]).toMatchObject({
      shows_delay_seconds: 45,
      shows_concurrent_downloads: 0,
      shows_delay_jitter_seconds: 5,
    });
  });

  it("refuses a wait over an hour", async () => {
    const update = open();
    const wait = await screen.findByLabelText("Wait between videos (seconds)");
    await waitFor(() => expect((wait as HTMLInputElement).value).toBe("20"));
    fireEvent.change(wait, { target: { value: "4000" } });
    fireEvent.click(screen.getByRole("button", { name: /save/i }));
    expect(await screen.findByText("At most 3600 seconds")).toBeTruthy();
    expect(update).not.toHaveBeenCalled();
  });
});
