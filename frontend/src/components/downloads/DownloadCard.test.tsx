// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { DownloadItem } from "@/types/download";
import { DownloadCard } from "./DownloadCard";

const env = vi.hoisted(() => ({ match: vi.fn(), confirm: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/api", () => ({ observatoryApi: { matchFavorites: env.match } }));
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => env.confirm }));
vi.mock("sonner", () => ({ toast: { error: env.error } }));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

function shiftDelete(call?: Promise<void>) {
  const onDeleteFile = vi.fn(() => call);
  render(
    <DownloadCard
      item={
        { id: 1, url: "u", title: "Clip", status: "completed", output_path: "/m/a" } as DownloadItem
      }
      onPlay={vi.fn()}
      onClear={vi.fn()}
      onDeleteFile={onDeleteFile}
      onRetry={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Delete file from disk/ }), {
    shiftKey: true,
  });
  return onDeleteFile;
}

describe("DownloadCard delete file", () => {
  it("confirms with the warning for a favorite, even with Shift", async () => {
    env.match.mockResolvedValue({ favorites: ["/m/a"] });
    env.confirm.mockResolvedValue(false);
    const onDeleteFile = shiftDelete();
    await waitFor(() => expect(env.confirm).toHaveBeenCalled());
    expect(JSON.stringify(env.confirm.mock.calls[0])).toContain("favorites in Observatory");
    expect(onDeleteFile).not.toHaveBeenCalled();
  });

  it("skips the confirm with Shift for any other file", async () => {
    env.match.mockResolvedValue({ favorites: [] });
    const onDeleteFile = shiftDelete();
    await waitFor(() => expect(onDeleteFile).toHaveBeenCalledWith(1));
    expect(env.confirm).not.toHaveBeenCalled();
  });

  it("deletes once for a double click, until the delete settles", async () => {
    env.match.mockResolvedValue({ favorites: [] });
    const onDeleteFile = shiftDelete(new Promise<void>(() => {}));
    const button = screen.getByRole("button", { name: /Delete file from disk/ });
    fireEvent.click(button, { shiftKey: true });
    await waitFor(() => expect(onDeleteFile).toHaveBeenCalled());
    fireEvent.click(button, { shiftKey: true });
    expect(env.match).toHaveBeenCalledTimes(1);
    expect(onDeleteFile).toHaveBeenCalledTimes(1);
  });

  it("deletes nothing when favorites cannot be read", async () => {
    env.match.mockRejectedValue(new Error("offline"));
    const onDeleteFile = shiftDelete();
    await waitFor(() => expect(env.error).toHaveBeenCalledWith("offline"));
    expect(onDeleteFile).not.toHaveBeenCalled();
  });
});
