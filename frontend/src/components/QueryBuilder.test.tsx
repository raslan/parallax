// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { QueryBuilder } from "./QueryBuilder";
import { useQueryBuilder, type FieldDef } from "@/hooks/useQueryBuilder";

afterEach(cleanup);

// cmdk and Radix measure themselves with ResizeObserver, which jsdom lacks.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
Element.prototype.scrollIntoView = () => {};

const FIELDS: FieldDef<object>[] = [
  {
    key: "size",
    label: "File size",
    category: "numeric",
    valueType: "number",
    operators: ["gt"],
    defaultOperator: "gt",
    defaultValue: 10,
    test: () => true,
  },
];

function Harness({ onOutside }: { onOutside: () => void }) {
  const qb = useQueryBuilder(FIELDS);
  return (
    <>
      <QueryBuilder
        registry={FIELDS}
        clauses={qb.clauses}
        fieldsByKey={qb.fieldsByKey}
        onAdd={qb.addClause}
        onRemove={qb.removeClause}
        onUpdate={qb.updateClause}
      />
      <button type="button" onClick={onOutside}>
        Below the filters
      </button>
    </>
  );
}

/** A real click: the press, then the click it ends in. */
function tap(el: Element) {
  fireEvent.pointerDown(el);
  fireEvent.mouseDown(el);
  fireEvent.click(el);
}

/** Add a condition (it opens), and report whether its editor was still open at an outside click. */
function setup() {
  const openAtClick: boolean[] = [];
  render(<Harness onOutside={() => openAtClick.push(screen.queryByRole("spinbutton") !== null)} />);
  fireEvent.click(screen.getByRole("button", { name: "Add filter" }));
  fireEvent.click(screen.getByRole("option", { name: "File size" }));
  return openAtClick;
}

describe("QueryBuilder open condition", () => {
  it("stays open while the pointer is only down outside it, so nothing moves under it", () => {
    setup();
    fireEvent.pointerDown(screen.getByRole("button", { name: "Below the filters" }));
    fireEvent.mouseDown(screen.getByRole("button", { name: "Below the filters" }));
    expect(screen.getByRole("spinbutton")).toBeTruthy();
  });

  it("folds on a click outside, which still reaches what was clicked", () => {
    const openAtClick = setup();
    tap(screen.getByRole("button", { name: "Below the filters" }));
    expect(openAtClick).toHaveLength(1);
    expect(screen.queryByRole("spinbutton")).toBeNull();
  });

  it("stays open on a click inside, and opens again from its pill", () => {
    setup();
    tap(screen.getByRole("spinbutton"));
    expect(screen.getByRole("spinbutton")).toBeTruthy();
    tap(document.body);
    expect(screen.queryByRole("spinbutton")).toBeNull();
    tap(screen.getByText("File size"));
    expect(screen.getByRole("spinbutton")).toBeTruthy();
  });

  it("stays open when a press that began inside ends in a click outside", () => {
    setup();
    fireEvent.pointerDown(screen.getByRole("spinbutton"));
    fireEvent.click(document.body);
    expect(screen.getByRole("spinbutton")).toBeTruthy();
  });
});
