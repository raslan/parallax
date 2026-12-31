// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import type { ReactNode } from "react";

const calls = vi.hoisted(() => ({ success: vi.fn(), warning: vi.fn(), files: vi.fn() }));
vi.mock("sonner", () => ({ toast: calls }));
vi.mock("@/hooks/useEventSource", () => ({ useEventSource: () => {} }));
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, api: { ...actual.api, getJobFiles: () => calls.files() as unknown } };
});

import { useJobsFeed } from "@/hooks/useJobsFeed";
import { qk } from "@/lib/api";
import { resetJobFiles } from "@/lib/jobFilesStore";

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  cleanup();
  resetJobFiles();
});

function finish() {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  const job = (status: string) => [{ id: 1, type: "compress", status, processed_files: 0 }];
  client.setQueryData(qk.jobs(), job("running"));
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
  renderHook(() => useJobsFeed(), { wrapper });
  client.setQueryData(qk.jobs(), job("completed"));
}
const files = (...states: string[]) => ({
  kind: "video",
  files: states.map((state, id) => ({ id, path: `/${id}`, state })),
});

it("says how many files of a finished job failed, as a warning", async () => {
  calls.files.mockResolvedValue(files("done", "failed"));
  finish();
  await waitFor(() => expect(calls.warning).toHaveBeenCalledTimes(1));
  expect(calls.warning.mock.calls[0]![0]).toBe("Compress finished: 1 of 2 failed");
  expect(calls.success).not.toHaveBeenCalled();
});

it.each([
  ["none failed", () => Promise.resolve(files("done", "done"))],
  ["its files cannot be read", () => Promise.reject(new Error("no"))],
])("says it finished when %s", async (_, answer) => {
  calls.files.mockImplementation(answer);
  finish();
  await waitFor(() => expect(calls.success).toHaveBeenCalledTimes(1));
  expect(calls.success.mock.calls[0]![0]).toBe("Compress finished");
  expect(calls.warning).not.toHaveBeenCalled();
});
