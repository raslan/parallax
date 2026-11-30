import { Link, useLocation } from "react-router";
import { Search, Settings } from "lucide-react";
import { Separator } from "@/components/ui/separator";
import { SlidingTabs } from "@/components/layout/SlidingTabs";
import { useCurrentRoot } from "@/hooks/observatory/useCurrentRoot";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { observatoryHref } from "@/lib/observatoryRoutes";
import { LibrarySheet } from "./LibrarySheet";
import { LibrarySwitcher } from "./LibrarySwitcher";
import { ObservatoryMark } from "./ObservatoryMark";
import { ParallaxMark } from "./ParallaxMark";
import { observatoryTab, observatoryTabs } from "./observatory-nav";

/**
 * Fixed 56px bar in the shape of Parallax's own header: mark and name, sliding tabs, the library
 * switcher (two or more libraries), search, the settings gear, and the way back. Every link
 * names the current library.
 */
export function ObservatoryHeader({ onOpenSearch }: { onOpenSearch: () => void }) {
  const active = observatoryTab(useLocation().pathname);
  const { rootId, roots, select } = useCurrentRoot();
  const desktop = useMediaQuery("(min-width: 768px)");
  const manageHref = observatoryHref(rootId, "settings");
  const switcher = { roots, currentId: rootId, onSelect: select, manageHref };

  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-[hsl(var(--sidebar-border))] bg-[hsl(var(--sidebar))] px-4">
      <Link
        to={observatoryHref(rootId, "library")}
        aria-label="Observatory home"
        className="flex items-center gap-2.5"
      >
        <ObservatoryMark size={26} animate />
        <span
          className={
            roots.length > 1
              ? "hidden text-sm font-semibold tracking-tight text-foreground sm:inline"
              : "text-sm font-semibold tracking-tight text-foreground"
          }
        >
          Observatory
        </span>
      </Link>

      <Separator
        orientation="vertical"
        className="mx-1 hidden h-6 bg-[hsl(var(--sidebar-border))] md:block"
      />

      <SlidingTabs
        tabs={observatoryTabs(rootId)}
        activeId={active}
        label="Observatory tabs"
        iconOnlyBelowLg
      />

      <div className="ml-auto flex min-w-0 items-center gap-2">
        {desktop ? <LibrarySwitcher {...switcher} /> : <LibrarySheet {...switcher} />}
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
          to={manageHref}
          aria-label="Observatory settings"
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-border text-muted-foreground transition-colors hover:bg-[hsl(var(--sidebar-accent))] hover:text-foreground md:min-h-9 md:min-w-9"
        >
          <Settings className="h-4 w-4" />
        </Link>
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
