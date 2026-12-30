import { describe, expect, it } from "vitest";
import type { Clause, FieldDef, Operator } from "@/hooks/useQueryBuilder";
import { clauseText } from "@/lib/clauseText";

const field = (over: Partial<FieldDef<unknown>>): FieldDef<unknown> => ({
  key: "f",
  label: "Field",
  category: "numeric",
  valueType: "number",
  operators: ["gt", "lt"],
  defaultOperator: "gt",
  defaultValue: 0,
  ...over,
});
const clause = (operator: Operator, value: unknown): Clause => ({
  id: "1",
  fieldKey: "f",
  operator,
  value,
  joinToNext: "AND",
});

describe("clauseText", () => {
  it("words each kind of value as the filter builder's pill does", () => {
    expect(clauseText(field({ label: "Size (MB)" }), clause("gt", 500))).toBe("Size (MB) > 500");
    expect(clauseText(field({ valueType: "percent" }), clause("lt", 40))).toBe("Field < 40%");
    expect(
      clauseText(
        field({ valueType: "select", options: [{ label: "HEVC", value: "hevc" }] }),
        clause("neq", "hevc"),
      ),
    ).toBe("Field ≠ HEVC");
    expect(
      clauseText(field({ valueType: "text" }), clause("not_contains", { text: "sample" })),
    ).toBe(`Field doesn't contain "sample"`);
    expect(
      clauseText(field({ valueType: "text" }), clause("fuzzy_contains", { text: "cat" })),
    ).toBe('Field ~contains "cat" ~40%');
    expect(
      clauseText(field({ valueType: "date_offset" }), clause("gt", { date: "2024-05-01" })),
    ).toBe("Field > 2024-05-01");
  });

  it("says yes or no only where a yes/no field has both", () => {
    const flag = field({ label: "Favorite", valueType: "boolean" });
    expect(clauseText({ ...flag, operators: ["eq"] }, clause("eq", true))).toBe("Favorite");
    expect(clauseText({ ...flag, operators: ["eq", "neq"] }, clause("neq", true))).toBe(
      "Favorite is not",
    );
  });
});
