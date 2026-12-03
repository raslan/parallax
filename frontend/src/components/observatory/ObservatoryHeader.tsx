import { Link, useLocation } from "react-router";
import { Search, Settings } from "lucide-react";
import { Separator } from "@/components/ui/separator";
import { SlidingTabs } from "@/components/layout/SlidingTabs";
import { useCurrentRoot } from "@/hooks/observatory/useCurrentRoot";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { OB_CONTROL, OB_ICON_CONTROL } from "@/lib/observatoryControls";
import { observatoryHref } from "@/lib/observatoryRoutes";
import { cn } from "@/lib/utils";
import { LibrarySheet } from "./LibrarySheet";
import { LibrarySwitcher } from "./LibrarySwitcher";
import { ObservatoryMark } from "./ObservatoryMark";
import { ParallaxMark } from "./ParallaxMark";
import { observatoryTab, observatoryTabs } from "./observatory-nav";

/**
 * Fixed 56px bar in the shape of Parallax's own header: mark and name, sliding tabs, the library
 * switcher (two or more libraries), search, the settings gear, and the way back (on a phone the
 * bottom bar carries it). Every link names the current library.
 */
export function ObservatoryHeader({ onOpenSearch }: { onOpenSearch: () => void }) {
  const active = observatoryTab(useLocation().pathname);
  const { rootId, roots, select } = useCurrentRoot();
  const desktop = useIsDesktop();
  const manageHref = observatoryHref(rootId, "settings");
  const switcher = { roots, currentId: rootId, onSelect: select, manageHref };

  return (
    <header className="app-header flex shrink-0 items-center gap-3 border-b border-[hsl(var(--sidebar-border))] bg-[hsl(var(--sidebar))]">
      <Link
        to={observatoryHref(rootId, "library")}
        aria-label="Observatory home"
        className="touch-target flex items-center gap-2.5"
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
          className={cn(
            OB_CONTROL,
            "hidden min-w-48 items-center gap-2 rounded-full border border-border text-xs text-muted-foreground transition-colors hover:bg-[hsl(var(--sidebar-accent))] hover:text-foreground md:inline-flex",
          )}
        >
          <Search className="h-4 w-4 shrink-0" />
          Search your library
        </button>
        <Link
          to={manageHref}
          aria-label="Observatory settings"
          className={cn(
            OB_ICON_CONTROL,
            "inline-flex items-center justify-center rounded-full border border-border text-muted-foreground transition-colors hover:bg-[hsl(var(--sidebar-accent))] hover:text-foreground",
          )}
        >
          <Settings className="h-4 w-4" />
        </Link>
        {/* On a phone the bottom bar carries this. */}
        {desktop && (
          <Link
            to="/"
            aria-label="Parallax"
            className={cn(
              OB_CONTROL,
              "inline-flex items-center gap-2 rounded-full border border-[var(--px-accent-border)] text-sm text-primary transition-colors hover:bg-[hsl(var(--sidebar-accent))]",
            )}
          >
            <ParallaxMark size={20} animate />
            <span>Parallax</span>
          </Link>
        )}
      </div>
    </header>
  );
}
