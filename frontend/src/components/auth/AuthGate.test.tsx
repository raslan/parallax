// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthGate } from "./AuthGate";
import { authApi, type AuthStatus } from "@/lib/api/auth";
import { qk } from "@/lib/api/queryKeys";
import { reloadPage } from "@/lib/reloadPage";

vi.mock("@/lib/api/auth", () => ({ authApi: { status: vi.fn() } }));
vi.mock("@/lib/reloadPage", () => ({ reloadPage: vi.fn() }));
vi.mock("./AuthPage", () => ({
  AuthPage: ({ mode }: { mode: string }) => <div>auth page: {mode}</div>,
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

function renderGate(qc = client()) {
  return render(
    <QueryClientProvider client={qc}>
      <AuthGate>
        <div>the app</div>
      </AuthGate>
    </QueryClientProvider>,
  );
}

const status = (over: Partial<AuthStatus>): AuthStatus => ({
  enabled: true,
  configured: true,
  authenticated: false,
  username: null,
  ...over,
});

describe("AuthGate", () => {
  it("shows a loading state until the status arrives, and not the app", () => {
    vi.mocked(authApi.status).mockReturnValue(new Promise(() => {}));
    renderGate();
    expect(screen.getByRole("status", { name: "Loading" })).toBeTruthy();
    expect(screen.queryByText("the app")).toBeNull();
  });

  it("renders the app when authentication is off", async () => {
    vi.mocked(authApi.status).mockResolvedValue(status({ enabled: false, configured: false }));
    renderGate();
    expect(await screen.findByText("the app")).toBeTruthy();
  });

  it("renders the app when signed in", async () => {
    vi.mocked(authApi.status).mockResolvedValue(status({ authenticated: true, username: "owner" }));
    renderGate();
    expect(await screen.findByText("the app")).toBeTruthy();
  });

  it("shows the setup page when no account exists", async () => {
    vi.mocked(authApi.status).mockResolvedValue(status({ configured: false }));
    renderGate();
    expect(await screen.findByText("auth page: setup")).toBeTruthy();
    expect(screen.queryByText("the app")).toBeNull();
  });

  it("shows the login page when signed out", async () => {
    vi.mocked(authApi.status).mockResolvedValue(status({}));
    renderGate();
    expect(await screen.findByText("auth page: login")).toBeTruthy();
    expect(screen.queryByText("the app")).toBeNull();
  });

  it("keeps the same top-edge backdrop from the loading screen through sign-in", async () => {
    vi.mocked(authApi.status).mockResolvedValue(status({}));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={qc}>
        <AuthGate>
          <div>the app</div>
        </AuthGate>
      </QueryClientProvider>,
    );
    const backdrop = container.querySelector("[aria-hidden]");
    expect(backdrop).not.toBeNull();
    await screen.findByText("auth page: login");
    await act(async () => {
      qc.setQueryData(qk.auth(), status({ authenticated: true }));
    });
    await screen.findByText("the app");
    expect(container.querySelector("[aria-hidden]")).toBe(backdrop);
  });

  it("loads the page fresh, once, when a signed-in visitor is signed out", async () => {
    vi.mocked(authApi.status).mockResolvedValue(status({ authenticated: true }));
    const qc = client();
    renderGate(qc);
    await screen.findByText("the app");
    expect(reloadPage).not.toHaveBeenCalled();

    vi.mocked(authApi.status).mockResolvedValue(status({}));
    await act(() => qc.invalidateQueries({ queryKey: qk.auth() }));
    await waitFor(() => expect(reloadPage).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("the app")).toBeNull();
    expect(screen.queryByText(/auth page/)).toBeNull();

    await act(() => qc.invalidateQueries({ queryKey: qk.auth() }));
    expect(reloadPage).toHaveBeenCalledTimes(1);
  });

  it("does not reload on a first visit to the login page, nor on signing in", async () => {
    vi.mocked(authApi.status).mockResolvedValue(status({}));
    const qc = client();
    renderGate(qc);
    await screen.findByText("auth page: login");
    act(() => void qc.setQueryData(qk.auth(), status({ authenticated: true })));
    await screen.findByText("the app");
    expect(reloadPage).not.toHaveBeenCalled();
  });

  it("keeps the app, without a reload, while the server does not answer", async () => {
    vi.mocked(authApi.status).mockResolvedValue(status({ authenticated: true }));
    const qc = client();
    renderGate(qc);
    await screen.findByText("the app");
    vi.mocked(authApi.status).mockRejectedValue(new Error("502: Bad gateway"));
    await act(() => qc.invalidateQueries({ queryKey: qk.auth() }));
    expect(authApi.status).toHaveBeenCalledTimes(2);
    expect(screen.getByText("the app")).toBeTruthy();
    expect(reloadPage).not.toHaveBeenCalled();
  });

  it("offers a retry, and never the app, when the status cannot be read", async () => {
    vi.mocked(authApi.status).mockRejectedValue(new Error("Failed to fetch"));
    renderGate();
    await waitFor(() => expect(screen.getByText("Can't reach Parallax")).toBeTruthy());
    expect(screen.queryByText("the app")).toBeNull();
    expect(screen.getByRole("button", { name: /retry/i })).toBeTruthy();
  });
});
