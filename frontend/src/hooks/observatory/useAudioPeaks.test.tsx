// @vitest-environment jsdom
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { observatoryApi } from "@/lib/api";
import { PeaksPending } from "@/lib/api/observatory";
import { useAudioPeaks } from "./useAudioPeaks";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function setup(relPath: string | null) {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(() => useAudioPeaks(relPath, 1), { wrapper });
}

describe("useAudioPeaks", () => {
  it("retries after the server's wait while the waveform is being drawn", async () => {
    const spy = vi
      .spyOn(observatoryApi, "peaks")
      .mockRejectedValueOnce(new PeaksPending(0.01))
      .mockRejectedValueOnce(new PeaksPending(0.01))
      .mockResolvedValue([1, 2, 3]);
    const { result } = setup("a.flac");
    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current).toEqual([1, 2, 3]));
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it("does not retry a missing file and stays null", async () => {
    const spy = vi
      .spyOn(observatoryApi, "peaks")
      .mockRejectedValue(new Error('404: {"detail":"x"}'));
    const { result } = setup("gone.flac");
    await waitFor(() => expect(spy).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(result.current).toBeNull();
  });

  it("keeps polling through a long run (a folder batch can take minutes)", async () => {
    const spy = vi.spyOn(observatoryApi, "peaks");
    for (let i = 0; i < 40; i++) spy.mockRejectedValueOnce(new PeaksPending(0.001));
    spy.mockResolvedValue([1, 2, 3]);
    const { result } = setup("big.flac");
    await waitFor(() => expect(result.current).toEqual([1, 2, 3]), { timeout: 5000 });
    expect(spy).toHaveBeenCalledTimes(41);
  });

  it("draws a flat line for a failed decode and stops", async () => {
    const zeros = new Array<number>(1024).fill(0);
    const spy = vi.spyOn(observatoryApi, "peaks").mockResolvedValue(zeros);
    const { result } = setup("broken.flac");
    await waitFor(() => expect(result.current).toEqual(zeros));
    await new Promise((r) => setTimeout(r, 50));
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("asks again when the file changed size and kept its date", async () => {
    const spy = vi.spyOn(observatoryApi, "peaks").mockResolvedValueOnce([1]).mockResolvedValue([2]);
    const client = new QueryClient();
    const { result, rerender } = renderHook(
      (size: number) => useAudioPeaks("a.flac", 1, { size, mtime: 5 }),
      {
        initialProps: 100,
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      },
    );
    await waitFor(() => expect(result.current).toEqual([1]));
    rerender(70);
    await waitFor(() => expect(result.current).toEqual([2]));
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("does not ask for a null path", () => {
    const spy = vi.spyOn(observatoryApi, "peaks");
    expect(setup(null).result.current).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });
});
