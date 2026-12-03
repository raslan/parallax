import { Check, ChevronDown, Settings } from "lucide-react";
import { Link } from "react-router";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { OB_CONTROL } from "@/lib/observatoryControls";
import { cn } from "@/lib/utils";
import type { ObsRoot } from "@/types/observatory";

/**
 * The desktop library switcher: a pill with the current library that opens the list (each with
 * its folder, the current one ticked) and "Manage libraries…". It renders nothing with fewer
 * than two libraries, so a single-library setup looks as it always did.
 */
export function LibrarySwitcher({
  roots,
  currentId,
  onSelect,
  manageHref,
}: {
  roots: ObsRoot[];
  currentId: number | null;
  onSelect: (id: number) => void;
  manageHref: string;
}) {
  if (roots.length < 2) return null;
  const current = roots.find((r) => r.id === currentId);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Switch library"
        className={cn(
          OB_CONTROL,
          "inline-flex max-w-56 items-center gap-1.5 rounded-full border border-border text-xs text-foreground transition-colors hover:bg-[hsl(var(--sidebar-accent))] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
        )}
      >
        <span className="truncate">{current?.name ?? "Library"}</span>
        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        {roots.map((r) => (
          <DropdownMenuItem
            key={r.id}
            aria-current={r.id === currentId || undefined}
            onSelect={() => onSelect(r.id)}
            className="items-start"
          >
            <Check className={r.id === currentId ? "mt-0.5" : "mt-0.5 opacity-0"} aria-hidden />
            <span className="min-w-0">
              <span className="block truncate font-medium">{r.name}</span>
              <span className="block truncate text-xs text-muted-foreground">{r.path}</span>
            </span>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link to={manageHref}>
            <Settings aria-hidden />
            Manage libraries…
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
