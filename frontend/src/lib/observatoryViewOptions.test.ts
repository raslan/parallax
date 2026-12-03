import { describe, expect, it, vi } from "vitest";
import { libraryFields } from "@/lib/observatoryFields";
import type { Clause } from "@/hooks/useQueryBuilder";
import { activeViewChips } from "./observatoryViewOptions";

const fieldsByKey = Object.fromEntries(libraryFields.map((f) => [f.key, f]));

const clause = (over: Partial<Clause>): Clause => ({
  id: "c1",
  fieldKey: "size",
  operator: "gt",
  value: 50,
  joinToNext: "AND",
  ...over,
});

/** Nothing chosen: no name, every kind, the default sort, no filters. */
function view(over: Partial<Parameters<typeof activeViewChips>[0]> = {}) {
  return {
    search: "",
    onSearch: vi.fn(),
    kind: "all" as const,
    onKind: vi.fn(),
    sort: "added" as const,
    sortDir: "desc" as const,
    onSort: vi.fn(),
    showSort: true,
    builder: { clauses: [] as Clause[], fieldsByKey, removeClause: vi.fn() },
    ...over,
  };
}

const labels = (v: ReturnType<typeof view>) => activeViewChips(v).map((c) => c.label);

describe("activeViewChips", () => {
  it("has none when nothing is chosen, and none for a name of only spaces", () => {
    expect(labels(view())).toEqual([]);
    expect(labels(view({ search: "   " }))).toEqual([]);
  });

  it("names the name filter, the kind, the sort and each filter, in that order", () => {
    const v = view({
      search: " night ",
      kind: "image" as never,
      sort: "size" as never,
      builder: {
        clauses: [
          clause({}),
          clause({ id: "c2", fieldKey: "kind", operator: "eq", value: "video" }),
        ],
        fieldsByKey,
        removeClause: vi.fn(),
      },
    });
    expect(labels(v)).toEqual([
      "Name: night",
      "Show: Photos",
      "Sort: Size",
      "File size > 50",
      "Kind = Video",
    ]);
  });

  it("counts the default sort turned the other way, and says which way", () => {
    const [chip] = activeViewChips(view({ sortDir: "asc" as never }));
    expect(chip).toMatchObject({ label: "Sort: Added to library", dir: "asc" });
  });

  it("leaves the sort out on a page that does not show it", () => {
    expect(labels(view({ sort: "name" as never, showSort: false }))).toEqual([]);
  });

  it("resets only the one thing a chip stands for", () => {
    const removeClause = vi.fn();
    const v = view({
      search: "a",
      kind: "video" as never,
      sort: "name" as never,
      builder: { clauses: [clause({})], fieldsByKey, removeClause },
    });
    const [name, kind, sort, filter] = activeViewChips(v);
    name!.remove();
    expect(v.onSearch).toHaveBeenCalledWith("");
    expect(v.onKind).not.toHaveBeenCalled();
    kind!.remove();
    expect(v.onKind).toHaveBeenCalledWith("all");
    // Choosing a key takes its own direction, which for the default key is the default sort.
    sort!.remove();
    expect(v.onSort).toHaveBeenCalledWith("added");
    filter!.remove();
    expect(removeClause).toHaveBeenCalledWith("c1");
  });
});
