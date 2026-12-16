import { useEffect, useRef, useState } from "react";
import { Calendar as CalendarIcon, Plus, X } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LabeledSlider } from "@/components/LabeledSlider";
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
    <div className="flex flex-wrap gap-1.5">
      {field.presets.map((p) => (
        <button
          key={p.label}
          type="button"
          onClick={() => onChange(p.value)}
          className={cn(
            "rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors pointer-coarse:min-h-11",
            value === p.value
              ? "border-primary bg-primary/15 text-primary"
              : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground",
          )}
        >
          {p.label}
        </button>
      ))}
    </div>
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
          <input
            type="number"
            value={(value as number) ?? ""}
            onChange={(e) => onChange(Number(e.target.value))}
            className="h-8 w-20 rounded-md border border-border bg-background px-2 text-sm font-mono"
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
    const modeBtn = (active: boolean) =>
      cn(
        "flex-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors pointer-coarse:min-h-11",
        active
          ? "border-primary bg-primary/15 text-primary"
          : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground",
      );
    const modeToggle = (
      <div className="flex gap-1.5">
        <button
          type="button"
          className={modeBtn(!absolute)}
          onClick={() => absolute && onChange({ n: 30, unit: "days" })}
        >
          Relative
        </button>
        <button
          type="button"
          className={modeBtn(absolute)}
          onClick={() => !absolute && onChange({ date: toIsoDate(new Date()) })}
        >
          Date
        </button>
      </div>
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
          <input
            type="number"
            value={v.n}
            onChange={(e) => onChange({ ...v, n: Number(e.target.value) })}
            className="h-8 w-16 rounded-md border border-border bg-background px-2 text-sm font-mono"
          />
          <span className="text-xs text-muted-foreground">ago</span>
        </div>
        <div className="flex gap-1.5">
          {(["days", "weeks", "months"] as const).map((unit) => (
            <button
              key={unit}
              type="button"
              onClick={() => onChange({ ...v, unit })}
              className={cn(
                "flex-1 rounded-md border px-2.5 py-1 text-xs font-medium capitalize transition-colors pointer-coarse:min-h-11",
                v.unit === unit
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground",
              )}
            >
              {unit}
            </button>
          ))}
        </div>
      </div>
    );
  }
  if (field.valueType === "select") {
    return (
      <div className="flex flex-wrap gap-1.5">
        {field.options?.map((opt) => (
          <button
            key={String(opt.value)}
            type="button"
            onClick={() => onChange(opt.value)}
            className={cn(
              "rounded-md border px-3 py-1.5 text-sm font-medium transition-colors pointer-coarse:min-h-11",
              value === opt.value
                ? "border-primary bg-primary/15 text-primary"
                : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground",
            )}
          >
            {opt.label}
          </button>
        ))}
      </div>
    );
  }
  if (field.valueType === "boolean") {
    return null;
  }
  const v = (value as { text: string; threshold?: number }) ?? { text: "" };
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <PhraseOperatorSelect field={field} value={operator} onChange={onOperatorChange} />
        <input
          type="text"
          value={v.text}
          onChange={(e) => onChange({ ...v, text: e.target.value })}
          className="h-8 min-w-[160px] flex-1 rounded-md border border-border bg-background px-2 text-sm"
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

function JoinerSwitch({ value, onToggle }: { value: "AND" | "OR"; onToggle: () => void }) {
  const isOr = value === "OR";
  return (
    <button
      type="button"
      onClick={onToggle}
      className="touch-target relative flex h-[34px] w-[88px] shrink-0 items-center rounded-full border border-border bg-px-elevated p-[3px]"
    >
      <span
        className="absolute top-[3px] h-[26px] w-[41px] rounded-full transition-all"
        style={{
          left: isOr ? "44px" : "3px",
          background: isOr ? "var(--px-cat-3)" : "var(--px-accent)",
        }}
      />
      <span
        className={cn(
          "relative z-10 flex-1 text-center text-2xs font-bold",
          !isOr && "text-px-on-accent",
        )}
      >
        AND
      </span>
      <span
        className={cn(
          "relative z-10 flex-1 text-center text-2xs font-bold",
          isOr && "text-px-on-accent",
        )}
      >
        OR
      </span>
    </button>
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
                onClick={() => setExpandedId(clause.id)}
                className="flex min-w-0 max-w-full cursor-pointer items-stretch overflow-hidden rounded-md border text-sm pointer-coarse:min-h-11"
                style={{ borderLeft: `3px solid ${CATEGORY_COLOR[field.category]}` }}
              >
                {/* Its click reaches the chip's handler; this is the keyboard's way to it. */}
                <button type="button" className="flex min-w-0 items-stretch text-left">
                  <span
                    className={cn(
                      "px-3 py-2 font-semibold",
                      textValue ? "shrink-0" : "min-w-0 wrap-anywhere",
                    )}
                  >
                    {field.label}
                  </span>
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
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemove(clause.id);
                  }}
                  className="flex w-9 shrink-0 items-center justify-center border-l text-muted-foreground hover:bg-destructive/20 hover:text-destructive pointer-coarse:w-11"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            {i < clauses.length - 1 && (
              <JoinerSwitch
                value={clause.joinToNext}
                onToggle={() =>
                  onUpdate(clause.id, { joinToNext: clause.joinToNext === "AND" ? "OR" : "AND" })
                }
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
