import { Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { isEnter } from "@/lib/enterKey";

/** The search box of a `FolderPicker`. With `onPath`, text starting with "/" is a path to go to. */
export function FolderSearch({
  query,
  onQuery,
  onSearch,
  onPath,
  onEnterTree,
  disabled,
}: {
  query: string;
  onQuery: (query: string) => void;
  onSearch?: () => void;
  onPath?: (path: string) => void;
  /** Moves the keyboard into the list below. */
  onEnterTree: () => void;
  disabled: boolean;
}) {
  const isPath = (text: string) => onPath !== undefined && text.trimStart().startsWith("/");
  const label = onPath ? "Search folders or paste a path" : "Search folders";

  const goToPath = () => {
    onQuery("");
    onPath?.(query.trim());
  };

  return (
    <div className="flex gap-2">
      <div className="relative min-w-0 flex-1">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          autoComplete="off"
          aria-label={label}
          placeholder={label}
          value={query}
          disabled={disabled}
          onChange={(e) => {
            const text = e.target.value;
            onQuery(text);
            if (text.trim() && !isPath(text)) onSearch?.();
          }}
          onKeyDown={(e) => {
            if (e.key !== "ArrowDown" && e.key !== "Enter") return;
            // Enter never submits a form the picker sits in.
            e.preventDefault();
            if (e.key === "Enter" && !isEnter(e)) return;
            if (e.key === "Enter" && isPath(query)) goToPath();
            else onEnterTree();
          }}
          className="px-9 pointer-coarse:h-11 [&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => onQuery("")}
            className="touch-target absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      {isPath(query) && (
        <Button
          type="button"
          variant="outline"
          onClick={goToPath}
          className="shrink-0 pointer-coarse:h-11"
        >
          Go
        </Button>
      )}
    </div>
  );
}
