// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ConfirmProvider } from "@/components/ConfirmProvider";
import type { HardwareInfo } from "@/types/hardware";
import { HardwareTab } from "./HardwareTab";

const { getHardware, installNvidia } = vi.hoisted(() => ({
  getHardware: vi.fn(),
  installNvidia: vi.fn(async () => ({ job_id: 9 })),
}));
vi.mock("@/lib/api", () => ({
  api: {
    getJob: vi.fn(async () => ({ id: 9, status: "running", progress: 10 })),
    getSettings: vi.fn(async () => ({ gpu_accel_enabled: true, gpu_accel_count: 0 })),
  },
  hardwareApi: { get: getHardware, installNvidia },
  qk: {
    job: (id: number) => ["job", id],
    hardware: () => ["hardware"],
    settings: () => ["settings"],
  },
}));

const show = (nvidia: Partial<HardwareInfo["nvidia"]>) => {
  getHardware.mockResolvedValue({
    gpus: [],
    nvidia: {
      installed: false,
      installed_bytes: 0,
      expected_bytes: 3 * 1024 ** 3,
      versions: {},
      installing_job_id: null,
      enabled: true,
      gpu_count: 0,
      nvidia_gpus: 0,
      gpus_in_use: 0,
      ...nvidia,
    },
  } satisfies HardwareInfo);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ConfirmProvider>
        <HardwareTab />
      </ConfirmProvider>
    </QueryClientProvider>,
  );
};

const press = async (name: string) => {
  const button = await screen.findByRole<HTMLButtonElement>("button", { name });
  await waitFor(() => expect(button.disabled).toBe(false));
  fireEvent.click(button);
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("HardwareTab NVIDIA install", () => {
  it("asks first when no NVIDIA card was found, giving the size the server reports", async () => {
    show({ nvidia_gpus: 0 });
    await press("Install");
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain("found no NVIDIA card");
    expect(dialog.textContent).toContain("3.0 GB");
    expect(installNvidia).not.toHaveBeenCalled();
  });

  it("does not install when cancelled", async () => {
    show({ nvidia_gpus: 0 });
    await press("Install");
    await press("Cancel");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(installNvidia).not.toHaveBeenCalled();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Install" }).disabled).toBe(false);
  });

  it("installs when confirmed", async () => {
    show({ nvidia_gpus: 0 });
    await press("Install");
    await press("Install anyway");
    await waitFor(() => expect(installNvidia).toHaveBeenCalledTimes(1));
  });

  it("installs at once when a card was found", async () => {
    show({ nvidia_gpus: 1 });
    await press("Install");
    await waitFor(() => expect(installNvidia).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("updates an installed package without asking, card or not", async () => {
    show({ installed: true, nvidia_gpus: 0 });
    await press("Update");
    await waitFor(() => expect(installNvidia).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});
