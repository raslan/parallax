// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { useQueryBuilder, type Clause } from "@/hooks/useQueryBuilder";
import { videoFields } from "@/lib/videoFields";
import { FilterRow } from "./FilterRow";

const media = vi.hoisted(() => ({ desktop: true }));
vi.mock("@/hooks/useMediaQuery", () => ({
  useMediaQuery: (q: string) => (q.includes("min-width") ? media.desktop : false),
}));

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  cleanup();
  media.desktop = true;
});

const START: Clause[] = [
  { id: "1", fieldKey: "size", operator: "gt", value: 500, joinToNext: "OR" },
  { id: "2", fieldKey: "duration", operator: "lt", value: 10, joinToNext: "AND" },
  { id: "3", fieldKey: "bitrate", operator: "gt", value: 7, joinToNext: "AND" },
];

function Page({ start = START, name = "" }: { start?: Clause[]; name?: string }) {
  const [clauses, setClauses] = useState(start);
  const [search, setSearch] = useState(name);
  const builder = useQueryBuilder(videoFields, { clauses, setClauses });
  return (
    <FilterRow search={search} onSearch={setSearch} registry={videoFields} builder={builder} />
  );
}
const chips = () => screen.getByRole("group", { name: "Active filters" });

describe("FilterRow", () => {
  it("shows nothing extra while nothing is filtered", () => {
    render(<Page start={[]} />);
    expect(screen.queryByRole("group", { name: "Active filters" })).toBeNull();
  });

  it("shows each condition with the joiner between, in the builder's order", () => {
    render(<Page />);
    const text = chips().textContent ?? "";
    expect(text).toMatch(/500.*or.*10.*and.*7/);
    expect(within(chips()).getAllByRole("button", { name: /^Remove/ })).toHaveLength(3);
  });

  it("removes only the chip whose × is pressed", () => {
    render(<Page />);
    fireEvent.click(within(chips()).getAllByRole("button", { name: /^Remove/ })[1]!);
    expect(chips().textContent).toMatch(/500.*or.*7/);
    expect(chips().textContent).not.toMatch(/10/);
  });

  it("opens the condition that was clicked, ready to edit", () => {
    render(<Page />);
    fireEvent.click(within(chips()).getAllByTitle("Edit this filter")[1]!);
    const sheet = screen.getByRole("dialog", { name: "View & Filter" });
    const boxes = within(sheet).getAllByRole("spinbutton");
    expect(boxes.map((b) => (b as HTMLInputElement).value)).toEqual(["10"]);
  });

  it("Clear all empties the filters and the name", () => {
    render(<Page name="cat" />);
    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(screen.queryByRole("group", { name: "Active filters" })).toBeNull();
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("");
  });

  it("on a phone the name, whose box is in the sheet, is a chip too", () => {
    render(<Page start={[]} name="cat" />);
    expect(screen.queryByRole("group", { name: "Active filters" })).toBeNull();
    cleanup();
    media.desktop = false;
    render(<Page start={[]} name="cat" />);
    expect(chips().textContent).toContain("Name: cat");
    fireEvent.click(within(chips()).getByRole("button", { name: "Remove Name: cat" }));
    expect(screen.queryByRole("group", { name: "Active filters" })).toBeNull();
  });
});
