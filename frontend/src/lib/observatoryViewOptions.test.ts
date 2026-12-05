import { describe, expect, it } from "vitest";
import type { Clause } from "@/hooks/useQueryBuilder";
import { activeFilterCount } from "./observatoryViewOptions";

const clause = (id: string): Clause => ({
  id,
  fieldKey: "size",
  operator: "gt",
  value: 50,
  joinToNext: "AND",
});

/** Nothing chosen: no name, every kind, no filters. */
function view(over: Partial<Parameters<typeof activeFilterCount>[0]> = {}) {
  return { search: "", kind: "all" as const, builder: { clauses: [] as Clause[] }, ...over };
}

describe("activeFilterCount", () => {
  it("is zero when nothing is chosen, and for a name of only spaces", () => {
    expect(activeFilterCount(view())).toBe(0);
    expect(activeFilterCount(view({ search: "   " }))).toBe(0);
  });

  it("counts the name filter, a kind other than all and each filter", () => {
    const clauses = [clause("c1"), clause("c2")];
    expect(
      activeFilterCount(view({ search: " night ", kind: "image" as never, builder: { clauses } })),
    ).toBe(4);
  });

  it("counts no kind on a page that has none", () => {
    expect(activeFilterCount(view({ kind: undefined }))).toBe(0);
  });
});
