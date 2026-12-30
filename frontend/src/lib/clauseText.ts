import type { Clause, FieldDef, Operator } from "@/hooks/useQueryBuilder";
import { formatDateValue, type DateValue } from "@/lib/dateValue";

export const OPERATOR_LABEL: Record<Operator, string> = {
  gt: ">",
  lt: "<",
  gte: "≥",
  lte: "≤",
  eq: "=",
  neq: "≠",
  contains: "contains",
  not_contains: "doesn't contain",
  fuzzy_contains: "~contains",
  starts_with: "starts with",
  ends_with: "ends with",
  regex: "regex",
};

// Word phrasing for the expanded editor, so operator + value read as one
// sentence ("is under 2160"). Fields with a different real-world meaning
// for gt/lt (e.g. date offsets) pass their own override map.
export const OPERATOR_PHRASE: Record<Operator, string> = {
  gt: "is over",
  lt: "is under",
  gte: "is at least",
  lte: "is at most",
  eq: "is",
  neq: "is not",
  contains: "contains",
  not_contains: "doesn't contain",
  fuzzy_contains: "roughly matches",
  starts_with: "starts with",
  ends_with: "ends with",
  regex: "matches regex",
};

export function formatClauseValue<T>(
  field: FieldDef<T>,
  operator: Operator,
  value: unknown,
): string {
  if (field.valueType === "number") return String(value);
  if (field.valueType === "percent") return `${value}%`;
  if (field.valueType === "date_offset") return formatDateValue(value as DateValue);
  if (field.valueType === "select") {
    return field.options?.find((o) => o.value === value)?.label ?? String(value);
  }
  if (field.valueType === "boolean") return "";
  const v = value as { text: string; threshold?: number };
  return operator === "fuzzy_contains" ? `"${v.text}" ~${v.threshold ?? 40}%` : `"${v.text}"`;
}

/** A condition on one line, worded as its pill in the filter builder: "Codec = HEVC". */
export function clauseText<T>(field: FieldDef<T>, clause: Clause): string {
  if (field.valueType === "boolean") {
    return field.operators.length > 1
      ? `${field.label} ${OPERATOR_PHRASE[clause.operator]}`
      : field.label;
  }
  const value = formatClauseValue(field, clause.operator, clause.value);
  return `${field.label} ${OPERATOR_LABEL[clause.operator]} ${value}`;
}
