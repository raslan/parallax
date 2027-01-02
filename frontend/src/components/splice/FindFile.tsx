import { ChevronDown, ChevronUp } from "lucide-react";
import { ToolbarSearch } from "@/components/DataToolbar";
import { IconButton } from "@/components/IconButton";

const STEPS = [
  { label: "Previous match", icon: ChevronUp, by: -1 },
  { label: "Next match", icon: ChevronDown, by: 1 },
] as const;

/** Finds a file in the merge order. Where the row is narrow it takes a line of its own. */
export function FindFile({
  query,
  count,
  place,
  onQuery,
  onStep,
}: {
  query: string;
  count: number;
  place: number;
  onQuery: (text: string) => void;
  onStep: (by: 1 | -1) => void;
}) {
  const said = count === 0 ? "No match" : place === 0 ? `${count} found` : `${place} of ${count}`;
  return (
    <div
      role="search"
      className="flex min-w-0 basis-80 items-center gap-1 max-md:grow @max-[36rem]/row:order-1 @max-[36rem]/row:basis-full"
    >
      <ToolbarSearch
        value={query}
        onChange={onQuery}
        onEnter={(back) => onStep(back ? -1 : 1)}
        placeholder="Find a file…"
        className="w-auto min-w-0 flex-1"
      />
      <span
        role="status"
        className="min-w-16 shrink-0 text-center text-xs tabular-nums text-muted-foreground"
      >
        {query.trim() && said}
      </span>
      {STEPS.map(({ label, icon: Icon, by }) => (
        <IconButton
          key={label}
          label={label}
          disabled={count === 0}
          onClick={() => onStep(by)}
          className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50 pointer-coarse:size-11"
        >
          <Icon className="h-3.5 w-3.5" aria-hidden />
        </IconButton>
      ))}
    </div>
  );
}
