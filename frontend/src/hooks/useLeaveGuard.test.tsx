// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes } from "react-router";

const confirmMock = vi.hoisted(() => vi.fn((_o: unknown) => Promise.resolve(false)));
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => confirmMock }));

import { useLeaveGuard } from "./useLeaveGuard";

function Page({ when }: { when: boolean }) {
  useLeaveGuard(when);
  return <Link to="/elsewhere">Away</Link>;
}
const app = (when: boolean) => (
  <MemoryRouter>
    <Routes>
      <Route path="/" element={<Page when={when} />} />
      <Route path="/elsewhere" element={<p>Elsewhere</p>} />
    </Routes>
  </MemoryRouter>
);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("useLeaveGuard", () => {
  it("lets links through when nothing is staged", () => {
    render(app(false));
    fireEvent.click(screen.getByText("Away"));
    expect(screen.getByText("Elsewhere")).toBeTruthy();
    expect(confirmMock).not.toHaveBeenCalled();
  });

  it("asks first and stays when the user keeps the changes", async () => {
    render(app(true));
    fireEvent.click(screen.getByText("Away"));
    await waitFor(() => expect(confirmMock).toHaveBeenCalled());
    expect(confirmMock.mock.calls[0]?.[0]).toMatchObject({ title: "Discard your unsaved order?" });
    expect(screen.queryByText("Elsewhere")).toBeNull();
  });

  it("leaves after the user agrees", async () => {
    confirmMock.mockResolvedValueOnce(true);
    render(app(true));
    fireEvent.click(screen.getByText("Away"));
    await waitFor(() => expect(screen.getByText("Elsewhere")).toBeTruthy());
  });

  it("warns on tab close only while changes are staged", () => {
    const { rerender } = render(app(true));
    const closing = () => {
      const e = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(closing()).toBe(true);
    rerender(app(false));
    expect(closing()).toBe(false);
  });
});
