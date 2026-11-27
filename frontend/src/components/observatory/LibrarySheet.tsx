import { useState } from "react";
import { Check, ChevronDown, Settings } from "lucide-react";
import { Link } from "react-router";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import type { ObsRoot } from "@/types/observatory";

/**
 * The phone library switcher: a compact chip with the current library that opens the same list
 * as the desktop dropdown in a bottom sheet. It renders nothing with fewer than two libraries.
 */
export function LibrarySheet({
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
  const [open, setOpen] = useState(false);
  if (roots.length < 2) return null;
  const current = roots.find((r) => r.id === currentId);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        aria-label="Switch library"
        className="inline-flex min-h-11 min-w-0 max-w-36 items-center gap-1 rounded-full border border-border px-3 text-xs text-foreground transition-colors hover:bg-[hsl(var(--sidebar-accent))] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="truncate">{current?.name ?? "Library"}</span>
        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      </SheetTrigger>
      <SheetContent
        side="bottom"
        className="gap-2 rounded-t-xl pb-[calc(1rem+env(safe-area-inset-bottom))]"
      >
        <SheetHeader>
          <SheetTitle>Libraries</SheetTitle>
          <SheetDescription className="sr-only">Choose which library to show.</SheetDescription>
        </SheetHeader>
        <ul className="flex flex-col">
          {roots.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                aria-pressed={r.id === currentId}
                onClick={() => {
                  onSelect(r.id);
                  setOpen(false);
                }}
                className="flex min-h-11 w-full items-start gap-2 rounded-md px-2 py-2 text-left hover:bg-foreground/5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Check
                  className={cn("mt-0.5 size-4 shrink-0", r.id !== currentId && "opacity-0")}
                  aria-hidden
                />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{r.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{r.path}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <Link
          to={manageHref}
          onClick={() => setOpen(false)}
          className="flex min-h-11 items-center gap-2 rounded-md border-t border-border px-2 pt-2 text-sm hover:bg-foreground/5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Settings className="size-4" aria-hidden />
          Manage libraries…
        </Link>
      </SheetContent>
    </Sheet>
  );
}
