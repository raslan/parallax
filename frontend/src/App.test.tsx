// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import App from "@/App";

vi.mock("@/components/auth/AuthGate", () => ({
  AuthGate: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/components/layout/Layout", async () => {
  const { Outlet } = await import("react-router");
  return {
    Layout: () => (
      <div data-testid="parallax">
        <Outlet />
      </div>
    ),
  };
});
vi.mock("@/components/observatory/ObservatoryLayout", async () => {
  const { Outlet } = await import("react-router");
  return {
    ObservatoryLayout: () => (
      <div data-testid="observatory">
        <Outlet />
      </div>
    ),
  };
});

afterEach(() => {
  cleanup();
  window.history.pushState({}, "", "/");
});

test.each([
  ["/no-such-page", "parallax", "Go to Home", "/"],
  ["/custom-shows/1/nope", "parallax", "Go to Home", "/"],
  ["/observatory/nope", "observatory", "Go to Library", "/observatory"],
])("%s says the page is not found, inside its own shell", async (path, shell, link, href) => {
  window.history.pushState({}, "", path);
  render(<App />);

  await screen.findByRole("heading", { name: "Page not found" });
  const back = within(screen.getByTestId(shell)).getByRole("link", { name: link });
  expect(back.getAttribute("href")).toBe(href);
});
