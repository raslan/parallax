import { useState, type WheelEventHandler } from "react";
import { cn } from "@/lib/utils";

/** A file's number in a list; typing another moves it there on Enter or on leaving the field. */
export function OrderNumberInput({
  value,
  max,
  onCommit,
  label,
  onWheel,
  className,
}: {
  value: number;
  max: number;
  onCommit: (n: number) => void;
  /** The accessible name, where no `<label>` around the field gives it one. */
  label?: string;
  onWheel?: WheelEventHandler<HTMLInputElement>;
  className?: string;
}) {
  const [draft, setDraft] = useState(String(value));
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setDraft(String(value));
  }

  function commit() {
    const n = Math.min(max, Math.max(1, parseInt(draft, 10) || value));
    if (n !== value) onCommit(n);
    setDraft(String(n));
  }

  return (
    <input
      type="number"
      aria-label={label}
      min={1}
      max={max}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onWheel={onWheel}
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
      className={cn(
        "w-14 rounded-md border border-primary/40 bg-px-elevated px-2 py-1 text-center text-sm font-semibold text-foreground transition-colors hover:border-primary focus:border-primary focus:outline-hidden focus:ring-1 focus:ring-primary",
        className,
      )}
    />
  );
}
