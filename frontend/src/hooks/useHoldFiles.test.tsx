// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { ActionRow } from "@/components/ActionRow";

vi.mock("@/hooks/useMediaQuery", () => ({ useMediaQuery: (q: string) => q.includes("min-width") }));

let height = 32;
beforeEach(() => {
  height = 32;
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(() => height);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const page = (selecting: boolean, mode: boolean) => (
  <main data-testid="page" style={{ overflowY: "auto" }}>
    <div>
      <ActionRow
        count={0}
        selecting={selecting}
        onStart={mode ? () => {} : undefined}
        onStop={mode ? () => {} : undefined}
      />
    </div>
  </main>
);
const scrolled = () => screen.getByTestId("page").scrollTop;

it("scrolls by the selection row when selecting starts, and back when it ends", () => {
  const view = render(page(false, true));
  view.rerender(page(true, true));
  expect(scrolled()).toBe(32);
  view.rerender(page(false, true));
  expect(scrolled()).toBe(0);
});

it("does not scroll for a row the page always has, but does when that row grows", () => {
  const view = render(page(true, false));
  expect(scrolled()).toBe(0);
  height = 60;
  view.rerender(page(true, false));
  expect(scrolled()).toBe(28);
});

it("does not scroll when such a row comes with the page's first results", () => {
  const view = render(page(false, false));
  view.rerender(page(true, false));
  expect(scrolled()).toBe(0);
});
