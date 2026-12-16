import { useRef } from "react";
import type { Scope } from "@/lib/libraryScope";
import { cn } from "@/lib/utils";
import { PICKED } from "@/lib/choiceStyles";

const OPTIONS: { id: Scope; label: string; hint: string }[] = [
  { id: "all", label: "All", hint: "Every file in the library, with no folders" },
  { id: "folder", label: "Folder", hint: "This folder's own files and its subfolders" },
  { id: "recurse", label: "Recurse", hint: "This folder and everything below it" },
];

/**
 * The scope switch: a radio group of three segments, so arrow keys move the choice and only the
 * chosen segment is in the tab order. Same shape as Observatory's Browse | Favorites pill, in
 * Parallax's rounding.
 */
export function ScopePill({ value, onChange }: { value: Scope; onChange: (s: Scope) => void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(e: React.KeyboardEvent, index: number) {
    const last = OPTIONS.length - 1;
    const next =
      e.key === "ArrowRight" || e.key === "ArrowDown"
        ? index === last
          ? 0
          : index + 1
        : e.key === "ArrowLeft" || e.key === "ArrowUp"
          ? index === 0
            ? last
            : index - 1
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? last
              : null;
    const option = next === null ? undefined : OPTIONS[next];
    if (!option) return;
    e.preventDefault();
    onChange(option.id);
    refs.current[next ?? 0]?.focus();
  }

  return (
    <div
      role="radiogroup"
      aria-label="Scope"
      className="inline-flex shrink-0 overflow-hidden rounded-md border border-border text-xs pointer-coarse:h-11"
    >
      {OPTIONS.map((o, i) => (
        <button
          key={o.id}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          tabIndex={value === o.id ? 0 : -1}
          title={o.hint}
          onClick={() => onChange(o.id)}
          onKeyDown={(e) => onKeyDown(e, i)}
          className={cn(
            "h-8 px-3 transition-colors pointer-coarse:h-full pointer-coarse:px-4",
            "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            value === o.id
              ? PICKED
              : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
