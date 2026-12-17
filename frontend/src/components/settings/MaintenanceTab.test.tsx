// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";

const maintenance = vi.hoisted(() => ({
  downloadLeftovers: vi.fn(),
  deleteDownloadLeftovers: vi.fn(),
  orphanBackups: vi.fn(),
  deleteOrphanBackups: vi.fn(),
  deprecations: vi.fn(),
  deleteDeprecations: vi.fn(),
}));
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, maintenanceApi: maintenance };
});
const confirm = vi.fn();
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => confirm }));

import { MaintenanceTab } from "./MaintenanceTab";

function renderTab() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MaintenanceTab />
    </QueryClientProvider>,
  );
}

const leftovers = {
  items: [
    {
      path: "/m/a/Clip.f251.webm",
      name: "Clip.f251.webm",
      folder: "/m/a",
      size: 2048,
      kind: "piece",
    },
    {
      path: "/m/a/Clip.f303.webm.part",
      name: "Clip.f303.webm.part",
      folder: "/m/a",
      size: 1024,
      kind: "partial",
    },
  ],
  total_bytes: 3072,
};

beforeEach(() => {
  maintenance.downloadLeftovers.mockResolvedValue(leftovers);
  maintenance.orphanBackups.mockResolvedValue({ items: [], total_bytes: 0 });
  confirm.mockResolvedValue(true);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const card = (title: string) =>
  screen.getByRole("heading", { name: title }).closest("div.rounded-xl") as HTMLElement;

describe("MaintenanceTab leftover downloads", () => {
  it("lists nothing until Find is pressed, then lists what it found", async () => {
    renderTab();
    expect(maintenance.downloadLeftovers).not.toHaveBeenCalled();
    fireEvent.click(within(card("Leftover download files")).getByRole("button", { name: "Find" }));
    expect(await screen.findByText("Clip.f251.webm")).toBeDefined();
    expect(screen.getByText("Unmerged part")).toBeDefined();
    expect(screen.getByText("Unfinished")).toBeDefined();
  });

  it("deletes only what is ticked, after a confirmation, and says what went", async () => {
    maintenance.deleteDownloadLeftovers.mockResolvedValue({
      deleted: ["/m/a/Clip.f251.webm"],
      failed: [],
    });
    const success = vi.spyOn(toast, "success").mockImplementation(() => "");
    renderTab();
    const task = card("Leftover download files");
    fireEvent.click(within(task).getByRole("button", { name: "Find" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Select Clip.f251.webm" }));
    fireEvent.click(
      within(task).getByRole("button", { name: /^Delete 1 download file|^Delete 1 file/ }),
    );
    await waitFor(() => expect(maintenance.deleteDownloadLeftovers).toHaveBeenCalled());
    expect(maintenance.deleteDownloadLeftovers).toHaveBeenCalledWith(["/m/a/Clip.f251.webm"]);
    expect(confirm).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(success).toHaveBeenCalled());
  });

  it("deletes nothing when the confirmation is declined", async () => {
    confirm.mockResolvedValue(false);
    renderTab();
    const task = card("Leftover download files");
    fireEvent.click(within(task).getByRole("button", { name: "Find" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Select every file" }));
    fireEvent.click(within(task).getByRole("button", { name: /^Delete/ }));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(maintenance.deleteDownloadLeftovers).not.toHaveBeenCalled();
  });

  it("names the files it could not delete", async () => {
    maintenance.deleteDownloadLeftovers.mockResolvedValue({
      deleted: [],
      failed: [{ path: "/m/a/Clip.f251.webm", error: "Permission denied" }],
    });
    const error = vi.spyOn(toast, "error").mockImplementation(() => "");
    renderTab();
    const task = card("Leftover download files");
    fireEvent.click(within(task).getByRole("button", { name: "Find" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Select every file" }));
    fireEvent.click(within(task).getByRole("button", { name: /^Delete/ }));
    await waitFor(() => expect(error).toHaveBeenCalled());
    expect(JSON.stringify(error.mock.calls[0])).toContain("Permission denied");
  });
});

describe("MaintenanceTab kept backups", () => {
  it("says when a backup file is missing and still lets it be cleared", async () => {
    maintenance.orphanBackups.mockResolvedValue({
      items: [
        {
          id: 4,
          kind: "video",
          name: "a.mkv",
          original_path: "/gone/a.mkv",
          size: 10,
          missing: true,
        },
      ],
      total_bytes: 0,
    });
    maintenance.deleteOrphanBackups.mockResolvedValue({ deleted: 1, freed_bytes: 0, refused: [] });
    renderTab();
    const task = card("Kept backups of removed libraries");
    fireEvent.click(within(task).getByRole("button", { name: "Find" }));
    expect(await within(task).findByText("File missing")).toBeDefined();
    expect(within(task).getByText(/never cleared by themselves/)).toBeDefined();
    fireEvent.click(within(task).getByRole("checkbox", { name: "Select a.mkv" }));
    fireEvent.click(within(task).getByRole("button", { name: /^Delete/ }));
    await waitFor(() => expect(maintenance.deleteOrphanBackups).toHaveBeenCalledWith([4]));
  });

  it("says so when every backup still belongs to a library", async () => {
    renderTab();
    fireEvent.click(
      within(card("Kept backups of removed libraries")).getByRole("button", { name: "Find" }),
    );
    expect(await screen.findByText(/still a library/)).toBeDefined();
  });
});

describe("Deprecations", () => {
  it("lists nothing until Find, then deletes only the ticked item", async () => {
    maintenance.deprecations.mockResolvedValue({
      items: [{ id: "deno", name: "Deno", reason: "Replaced.", path: "/data/deno", size: 10 }],
      total_bytes: 10,
    });
    maintenance.deleteDeprecations.mockResolvedValue({ deleted: ["deno"], failed: [] });
    renderTab();
    expect(maintenance.deprecations).not.toHaveBeenCalled();

    const card = screen.getByText("Deprecations").closest("div.rounded-lg, div.rounded-xl")!;
    const scope = within(card as HTMLElement);
    fireEvent.click(scope.getByRole("button", { name: "Find" }));
    fireEvent.click(await scope.findByRole("checkbox", { name: "Select Deno" }));
    fireEvent.click(scope.getByRole("button", { name: /^Delete 1/ }));
    await waitFor(() => expect(maintenance.deleteDeprecations).toHaveBeenCalledWith(["deno"]));
  });
});
