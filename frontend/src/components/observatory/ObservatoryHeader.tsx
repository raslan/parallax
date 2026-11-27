import { Link, useLocation } from "react-router";
import { Search } from "lucide-react";
import { Separator } from "@/components/ui/separator";
import { SlidingTabs } from "@/components/layout/SlidingTabs";
import { ObservatoryMark } from "./ObservatoryMark";
import { ParallaxMark } from "./ParallaxMark";
import { OBSERVATORY_TABS, observatoryTab } from "./observatory-nav";

/** Fixed 56px bar in the shape of Parallax's own header: mark and name, sliding tabs, search, and the way back. */
export function ObservatoryHeader({ onOpenSearch }: { onOpenSearch: () => void }) {
  const active = observatoryTab(useLocation().pathname);

  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-[hsl(var(--sidebar-border))] bg-[hsl(var(--sidebar))] px-4">
      <Link to="/observatory" aria-label="Observatory home" className="flex items-center gap-2.5">
        <ObservatoryMark size={26} animate />
        <span className="text-sm font-semibold tracking-tight text-foreground">Observatory</span>
      </Link>

      <Separator
        orientation="vertical"
        className="mx-1 hidden h-6 bg-[hsl(var(--sidebar-border))] md:block"
      />

      <SlidingTabs tabs={OBSERVATORY_TABS} activeId={active} label="Observatory tabs" />

      <div className="ml-auto flex items-center gap-2">
        <button
          type="button"
          onClick={onOpenSearch}
          data-ob-search-trigger
          aria-label="Search your library"
          className="hidden min-h-9 min-w-48 items-center gap-2 rounded-full border border-border px-4 text-xs text-muted-foreground transition-colors hover:bg-[hsl(var(--sidebar-accent))] hover:text-foreground md:inline-flex"
        >
          <Search className="h-4 w-4 shrink-0" />
          Search your library
        </button>
        <Link
          to="/"
          aria-label="Parallax"
          className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[var(--px-accent-border)] px-2 text-sm md:min-h-9 text-primary transition-colors hover:bg-[hsl(var(--sidebar-accent))] md:px-3.5 md:pl-2.5"
        >
          <ParallaxMark size={20} animate />
          <span className="hidden md:inline">Parallax</span>
        </Link>
      </div>
    </header>
  );
}
