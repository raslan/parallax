import { ArrowDown, ArrowUp } from "lucide-react";
import { IconButton } from "@/components/IconButton";
import type { SortDir } from "@/components/FileSelectGrid";
import { cn } from "@/lib/utils";

/**
 * The arrow of a sort direction, as Excel and Google Sheets draw it: it points the way the values
 * grow as you read down the list. Ascending (A first, smallest first) is a DOWN arrow, descending
 * (Z first, largest first) an UP arrow. Every sort control in the app uses this one icon.
 */
export function SortDirIcon({ dir, className }: { dir: SortDir; className?: string }) {
  const Icon = dir === "asc" ? ArrowDown : ArrowUp;
  return <Icon key={dir} className={className} aria-hidden />;
}

/** The order in plain words, for a tooltip or an accessible name. */
function sortDirLabel(dir: SortDir): string {
  return dir === "asc" ? "Ascending: A to Z, smallest first" : "Descending: Z to A, largest first";
}

/** The square button that flips a sort direction: the arrow, and the order in words on hover. */
export function SortDirButton({
  dir,
  onToggle,
  className,
}: {
  dir: SortDir;
  onToggle: () => void;
  className?: string;
}) {
  return (
    <IconButton
      label={sortDirLabel(dir)}
      onClick={onToggle}
      className={cn(
        "flex h-8 w-8 items-center justify-center rounded-md border border-input text-muted-foreground transition-colors hover:bg-accent hover:text-foreground pointer-coarse:h-11 pointer-coarse:w-11",
        className,
      )}
    >
      <SortDirIcon dir={dir} className="h-3.5 w-3.5 animate-pop" />
    </IconButton>
  );
}
