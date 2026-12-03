import type { FieldDef, Operator } from "@/hooks/useQueryBuilder";
import { formatDateValue, type DateValue } from "@/lib/dateValue";

const OPERATOR_LABEL: Record<Operator, string> = {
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

function formatValue<T>(field: FieldDef<T>, operator: Operator, value: unknown): string {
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

/**
 * A filter clause in short form, after its field's label: the operator's sign and the value.
 * A "boolean" field says everything in its label, so it has neither.
 */
export function clauseText<T>(field: FieldDef<T>, operator: Operator, value: unknown) {
  return { operator: OPERATOR_LABEL[operator], value: formatValue(field, operator, value) };
}
