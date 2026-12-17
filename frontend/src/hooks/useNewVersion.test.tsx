// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const toolUpdates = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, api: { ...actual.api, toolUpdates } };
});

import { useNewVersion } from "./useNewVersion";

afterEach(cleanup);

describe("useNewVersion", () => {
  it("is true only for a tool the button updates", async () => {
    toolUpdates.mockResolvedValue({
      tools: [{ id: "gallery", installed: "a", latest: "b", update_available: true }],
      checked_at: null,
    });
    const client = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(
      () => [useNewVersion("gallery", "node"), useNewVersion("ytdlp", "node")],
      { wrapper },
    );
    await waitFor(() => expect(result.current).toEqual([true, false]));
  });
});
