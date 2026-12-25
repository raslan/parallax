import { useEffect, useRef, useState } from "react";
import { Calendar as CalendarIcon, Plus, X } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ChoiceGroup } from "@/components/ChoiceGroup";
import { LabeledSlider } from "@/components/LabeledSlider";
import { Input } from "@/components/ui/input";
import { Calendar } from "@/components/ui/calendar";
import {
  formatDateValue,
  isAbsoluteDate,
  parseIsoDate,
  toIsoDate,
  type DateValue,
} from "@/lib/dateValue";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import type { Clause, FieldDef, Operator } from "@/hooks/useQueryBuilder";
import { cn } from "@/lib/utils";
import { isEnter } from "@/lib/enterKey";

const CATEGORY_COLOR: Record<string, string> = {
  numeric: "var(--px-cat-1)",
  label: "var(--px-cat-2)",
  search: "var(--px-cat-3)",
};

const CATEGORY_LABEL: Record<string, string> = {
  numeric: "File Properties",
  label: "Detection Labels",
  search: "Search",
};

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

// Word phrasing for the expanded editor, so operator + value read as one
// sentence ("is under 2160"). Fields with a different real-world meaning
// for gt/lt (e.g. date offsets) pass their own override map.
const OPERATOR_PHRASE: Record<Operator, string> = {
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

const DATE_OPERATOR_PHRASE: Partial<Record<Operator, string>> = {
  gt: "is after",
  lt: "is before",
};

function PhraseOperatorSelect<T>({
  field,
  value,
  onChange,
  phraseMap,
}: {
  field: FieldDef<T>;
  value: Operator;
  onChange: (op: Operator) => void;
  phraseMap?: Partial<Record<Operator, string>>;
}) {
  if (field.operators.length <= 1) {
    return (
      <span className="text-sm font-medium" style={{ color: "var(--px-accent)" }}>
        {phraseMap?.[value] ?? OPERATOR_PHRASE[value]}
      </span>
    );
  }
  return (
    <Select value={value} onValueChange={(v) => onChange(v as Operator)}>
      <SelectTrigger
        className="h-auto w-auto gap-1 border-0 bg-transparent p-0 text-sm font-medium shadow-none focus:ring-0 focus:ring-offset-0 [&>svg]:opacity-100"
        style={{ color: "var(--px-accent)" }}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {field.operators.map((op) => (
          <SelectItem key={op} value={op}>
            {phraseMap?.[op] ?? OPERATOR_PHRASE[op]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function PercentSlider({
  leading,
  value,
  onChange,
  min = 0,
  max = 100,
}: {
  leading: React.ReactNode;
  value: number;
  onChange: (v: number) => void;
  /** The range the slider covers, so it has no stretch where the value is not allowed. */
  min?: number;
  max?: number;
}) {
  return (
    <div className="flex w-full min-w-[260px] flex-col gap-2">
      <div className="flex items-center justify-between text-sm">
        {leading}
        <span
          className="rounded-md bg-primary/10 px-2 py-0.5 font-mono font-semibold"
          style={{ color: "var(--px-accent)" }}
        >
          {value}%
        </span>
      </div>
      <LabeledSlider
        label="Percent"
        min={min}
        max={max}
        step={1}
        value={value}
        onChange={onChange}
        className="pointer-coarse:h-11"
      />
    </div>
  );
}

function PresetChips<T>({
  field,
  value,
  onChange,
}: {
  field: FieldDef<T>;
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  if (!field.presets) return null;
  return (
    <ChoiceGroup
      label={`${field.label} presets`}
      value={field.presets.find((p) => p.value === value)?.label}
      onChange={(label) => onChange(field.presets!.find((p) => p.label === label)!.value)}
      options={field.presets.map((p) => ({ value: p.label, label: p.label }))}
    />
  );
}

function ValueEditor<T>({
  field,
  operator,
  value,
  onChange,
  onOperatorChange,
}: {
  field: FieldDef<T>;
  operator: Operator;
  value: unknown;
  onChange: (v: unknown) => void;
  onOperatorChange: (op: Operator) => void;
}) {
  if (field.valueType === "number") {
    return (
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <PhraseOperatorSelect field={field} value={operator} onChange={onOperatorChange} />
          <Input
            type="number"
            aria-label={field.label}
            value={(value as number) ?? ""}
            onChange={(e) => onChange(Number(e.target.value))}
            className="h-8 w-20 px-2 font-mono"
          />
          {field.unitLabel && (
            <span className="text-xs text-muted-foreground">{field.unitLabel}</span>
          )}
        </div>
        <PresetChips field={field} value={value} onChange={onChange} />
      </div>
    );
  }
  if (field.valueType === "percent") {
    return (
      <PercentSlider
        leading={
          <PhraseOperatorSelect field={field} value={operator} onChange={onOperatorChange} />
        }
        value={(value as number) ?? 0}
        onChange={onChange}
      />
    );
  }
  if (field.valueType === "date_offset") {
    const dv: DateValue = (value as DateValue) ?? { n: 30, unit: "days" };
    const absolute = isAbsoluteDate(dv);
    const modeToggle = (
      <ChoiceGroup
        label="How the date is given"
        value={absolute ? "date" : "relative"}
        onChange={(mode) =>
          onChange(mode === "date" ? { date: toIsoDate(new Date()) } : { n: 30, unit: "days" })
        }
        className="grid grid-cols-2"
        options={[
          { value: "relative", label: "Relative" },
          { value: "date", label: "Date" },
        ]}
      />
    );
    if (isAbsoluteDate(dv)) {
      return (
        <div className="flex flex-col gap-2.5">
          {modeToggle}
          <div className="flex flex-wrap items-center gap-2">
            <PhraseOperatorSelect
              field={field}
              value={operator}
              onChange={onOperatorChange}
              phraseMap={DATE_OPERATOR_PHRASE}
            />
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className="flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 font-mono text-sm pointer-coarse:h-11"
                >
                  <CalendarIcon className="h-3.5 w-3.5 text-muted-foreground" />
                  {dv.date}
                </button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-auto p-0">
                <Calendar
                  mode="single"
                  selected={parseIsoDate(dv.date)}
                  defaultMonth={parseIsoDate(dv.date)}
                  onSelect={(d) => d && onChange({ date: toIsoDate(d) })}
                />
              </PopoverContent>
            </Popover>
          </div>
        </div>
      );
    }
    const v = dv as { n: number; unit: "days" | "weeks" | "months" };
    return (
      <div className="flex flex-col gap-2.5">
        {modeToggle}
        <div className="flex flex-wrap items-center gap-2">
          <PhraseOperatorSelect
            field={field}
            value={operator}
            onChange={onOperatorChange}
            phraseMap={DATE_OPERATOR_PHRASE}
          />
          <Input
            type="number"
            aria-label={field.label}
            value={v.n}
            onChange={(e) => onChange({ ...v, n: Number(e.target.value) })}
            className="h-8 w-16 px-2 font-mono"
          />
          <span className="text-xs text-muted-foreground">ago</span>
        </div>
        <ChoiceGroup
          label="Unit"
          value={v.unit}
          onChange={(unit) => onChange({ ...v, unit })}
          className="grid grid-cols-3"
          itemClassName="capitalize"
          options={(["days", "weeks", "months"] as const).map((u) => ({ value: u, label: u }))}
        />
      </div>
    );
  }
  if (field.valueType === "select") {
    return (
      <div className="flex flex-col items-start gap-2.5">
        {field.operators.length > 1 && (
          <PhraseOperatorSelect field={field} value={operator} onChange={onOperatorChange} />
        )}
        <ChoiceGroup
          label={field.label}
          value={String(value)}
          onChange={(picked) =>
            onChange(field.options!.find((o) => String(o.value) === picked)!.value)
          }
          itemClassName="text-sm"
          options={(field.options ?? []).map((o) => ({ value: String(o.value), label: o.label }))}
        />
      </div>
    );
  }
  if (field.valueType === "boolean") {
    if (field.operators.length <= 1) return null;
    return (
      <ChoiceGroup
        label={field.label}
        value={operator}
        onChange={onOperatorChange}
        itemClassName="text-sm"
        options={field.operators.map((op) => ({ value: op, label: OPERATOR_PHRASE[op] }))}
      />
    );
  }
  const v = (value as { text: string; threshold?: number }) ?? { text: "" };
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <PhraseOperatorSelect field={field} value={operator} onChange={onOperatorChange} />
        <Input
          type="text"
          aria-label={field.label}
          value={v.text}
          onChange={(e) => onChange({ ...v, text: e.target.value })}
          className="h-8 min-w-[160px] flex-1 px-2"
          placeholder="Type to match…"
        />
      </div>
      {(operator === "fuzzy_contains" || field.showThreshold) && (
        <PercentSlider
          leading={<span className="text-xs font-medium text-muted-foreground">Similarity</span>}
          value={v.threshold ?? 40}
          onChange={(threshold) => onChange({ ...v, threshold })}
        />
      )}
    </div>
  );
}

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

function ExpandedClause<T>({
  field,
  clause,
  onUpdate,
  onCollapse,
}: {
  field: FieldDef<T>;
  clause: Clause;
  onUpdate: (id: string, patch: Partial<Clause>) => void;
  onCollapse: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  // A press that starts outside folds the editor, but only once the click has landed: folding on
  // the press moves everything below the editor out from under the pointer or finger.
  const pressedOutside = useRef(false);

  useEffect(() => {
    function handlePress(e: PointerEvent) {
      const target = e.target as Element | null;
      // The operator <Select>'s dropdown renders in a portal on document.body,
      // outside `ref`. Without this guard, clicking an option (e.g. "doesn't
      // contain") counts as an outside click and collapses the editor before
      // Radix can fire onValueChange, so the operator never changes.
      pressedOutside.current =
        !target?.closest?.("[data-radix-popper-content-wrapper]") &&
        !!ref.current &&
        !ref.current.contains(target as Node);
    }

    function handleClick() {
      if (pressedOutside.current) onCollapse();
      pressedOutside.current = false;
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (isEnter(e) || (e.key === "Escape" && !e.isComposing)) {
        onCollapse();
      }
    }

    // Whatever opened the editor is gone by now, so keyboard focus moves into it.
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus({ preventScroll: true });

    // Capture, so a control that stops its click still folds the editor.
    document.addEventListener("pointerdown", handlePress, true);
    document.addEventListener("click", handleClick, true);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("pointerdown", handlePress, true);
      document.removeEventListener("click", handleClick, true);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [onCollapse]);

  return (
    <div
      ref={ref}
      tabIndex={-1}
      className="flex w-fit min-w-[240px] max-w-[min(380px,calc(100vw-2rem))] flex-col gap-3 rounded-lg border-2 bg-px-elevated p-3.5"
      style={{
        borderColor: "var(--px-accent)",
        boxShadow: "0 0 0 4px var(--px-accent-dim)",
      }}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ background: CATEGORY_COLOR[field.category] }}
          />
          <span className="text-sm font-semibold">{field.label}</span>
        </div>
        <button
          type="button"
          aria-label="Done"
          onClick={() => onCollapse()}
          className="touch-target flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-destructive/20 hover:text-destructive"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <ValueEditor
        field={field}
        operator={clause.operator}
        value={clause.value}
        onChange={(v) => onUpdate(clause.id, { value: v })}
        onOperatorChange={(op) => onUpdate(clause.id, { operator: op })}
      />
    </div>
  );
}

export function QueryBuilder<T>({
  registry,
  clauses,
  fieldsByKey,
  onAdd,
  onRemove,
  onUpdate,
}: {
  registry: FieldDef<T>[];
  clauses: Clause[];
  fieldsByKey: Record<string, FieldDef<T>>;
  onAdd: (fieldKey: string) => string | null;
  onRemove: (id: string) => void;
  onUpdate: (id: string, patch: Partial<Clause>) => void;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const sectionColor: Record<string, string> = {};
  const grouped = registry.reduce<Record<string, FieldDef<T>[]>>((acc, f) => {
    const section = f.group ?? CATEGORY_LABEL[f.category] ?? f.category;
    sectionColor[section] = CATEGORY_COLOR[f.category] ?? "";
    (acc[section] ??= []).push(f);
    return acc;
  }, {});

  function handleAdd(fieldKey: string) {
    const newId = onAdd(fieldKey);
    setMenuOpen(false);
    setExpandedId(newId);
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      {clauses.map((clause, i) => {
        const field = fieldsByKey[clause.fieldKey];
        if (!field) return null;
        const isExpanded = expandedId === clause.id;
        // In a narrow chip the long part breaks, so the ✕ is never pushed out of it: typed text,
        // or else the field's name (some detection labels are longer than a phone is wide).
        const textValue = field.valueType === "text";
        return (
          // Wraps, so the joiner drops under a clause that fills a narrow row.
          <div key={clause.id} className="flex min-w-0 max-w-full flex-wrap items-center gap-3">
            {isExpanded ? (
              <ExpandedClause
                field={field}
                clause={clause}
                onUpdate={onUpdate}
                onCollapse={() => setExpandedId(null)}
              />
            ) : (
              <div
                className="relative flex min-w-0 max-w-full items-stretch overflow-hidden rounded-md border text-sm pointer-coarse:min-h-11"
                style={{ borderLeft: `3px solid ${CATEGORY_COLOR[field.category]}` }}
              >
                {/* Its ::after covers the chip, so the whole chip opens the editor. */}
                <button
                  type="button"
                  onClick={() => setExpandedId(clause.id)}
                  className="flex min-w-0 cursor-pointer items-stretch text-left after:absolute after:inset-0"
                >
                  <span
                    className={cn(
                      "px-3 py-2 font-semibold",
                      textValue ? "shrink-0" : "min-w-0 wrap-anywhere",
                    )}
                  >
                    {field.label}
                  </span>
                  {field.valueType === "boolean" && field.operators.length > 1 && (
                    <span className="border-l px-3 py-2 text-muted-foreground">
                      {OPERATOR_PHRASE[clause.operator]}
                    </span>
                  )}
                  {field.valueType !== "boolean" && (
                    <>
                      <span className="border-l px-3 py-2 text-muted-foreground">
                        {OPERATOR_LABEL[clause.operator]}
                      </span>
                      <span
                        className={cn(
                          "border-l px-3 py-2 font-mono",
                          textValue ? "min-w-0 wrap-anywhere" : "shrink-0",
                        )}
                      >
                        {formatValue(field, clause.operator, clause.value)}
                      </span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${field.label} filter`}
                  onClick={() => onRemove(clause.id)}
                  className="relative z-10 flex w-9 shrink-0 items-center justify-center border-l text-muted-foreground hover:bg-destructive/20 hover:text-destructive pointer-coarse:w-11"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            {i < clauses.length - 1 && (
              <ChoiceGroup
                label="Join with the next filter"
                value={clause.joinToNext}
                onChange={(joinToNext) => onUpdate(clause.id, { joinToNext })}
                className="shrink-0 flex-nowrap"
                itemClassName="font-bold text-2xs"
                options={[
                  { value: "AND", label: "AND" },
                  { value: "OR", label: "OR" },
                ]}
              />
            )}
          </div>
        );
      })}

      <Popover open={menuOpen} onOpenChange={setMenuOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="flex items-center gap-1.5 rounded-md border border-dashed border-border px-3 py-2 text-sm text-muted-foreground hover:border-solid pointer-coarse:min-h-11"
          >
            <Plus className="h-3.5 w-3.5" />
            Add filter
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[min(360px,92vw)] p-0">
          <Command>
            <CommandInput placeholder="Search fields…" />
            {/* Never past the screen (a phone on its side): the 3rem is the search field. */}
            <CommandList className="max-h-[min(360px,calc(var(--radix-popover-content-available-height)-3rem))]">
              <CommandEmpty>No fields match.</CommandEmpty>
              {Object.entries(grouped).map(([section, fields]) => (
                <CommandGroup
                  key={section}
                  heading={
                    <span className="flex items-center gap-2">
                      <span
                        className="h-2 w-2 rounded-sm"
                        style={{ background: sectionColor[section] }}
                      />
                      {section}
                    </span>
                  }
                >
                  {fields.map((f) => (
                    <CommandItem
                      key={f.key}
                      value={`${section} ${f.label}`}
                      onSelect={() => handleAdd(f.key)}
                    >
                      {f.label}
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}
