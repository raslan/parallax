import { Link, useLocation } from "react-router";
import { Search, Settings } from "lucide-react";
import { Separator } from "@/components/ui/separator";
import { SlidingTabs } from "@/components/layout/SlidingTabs";
import { useCurrentRoot } from "@/hooks/observatory/useCurrentRoot";
import { useObservatoryScan } from "@/hooks/observatory/useObservatoryScan";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { OB_CONTROL, OB_HEADER_CONTROL, OB_ICON_CONTROL } from "@/lib/observatoryControls";
import { LIBRARIES_SETTINGS_PATH, observatoryHref } from "@/lib/observatoryRoutes";
import { cn } from "@/lib/utils";
import { LibrarySheet } from "./LibrarySheet";
import { LibrarySwitcher } from "./LibrarySwitcher";
import { ObservatoryMark } from "./ObservatoryMark";
import { ParallaxMark } from "./ParallaxMark";
import { RefreshButton } from "./RefreshButton";
import { observatoryTab, observatoryTabs } from "./observatory-nav";

/**
 * Fixed 56px bar in the shape of Parallax's own header: mark and name, sliding tabs, the way back
 * (on a phone the bottom bar carries it), the library switcher (two or more libraries), Refresh
 * (the only one), search and the settings gear. Every link names the current library. It stays
 * mounted across pages, so it is what follows the running scan.
 */
export function ObservatoryHeader({ onOpenSearch }: { onOpenSearch: () => void }) {
  const active = observatoryTab(useLocation().pathname);
  const { rootId, roots, select } = useCurrentRoot();
  const desktop = useIsDesktop();
  const { scanning, progress, scan } = useObservatoryScan();
  const switcher = {
    roots,
    currentId: rootId,
    onSelect: select,
    manageHref: LIBRARIES_SETTINGS_PATH,
  };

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
              ? "hidden text-sm font-semibold tracking-tight text-foreground sm:inline md:hidden lg:inline"
              : "text-sm font-semibold tracking-tight text-foreground md:hidden lg:inline"
          }
        >
          Observatory
        </span>
      </Link>

      <Separator
        orientation="vertical"
        className="mx-1 hidden h-6 bg-[hsl(var(--sidebar-border))] md:block"
      />

      <SlidingTabs tabs={observatoryTabs(rootId)} activeId={active} label="Observatory tabs" />

      <div className="ml-auto flex min-w-0 items-center gap-1">
        {/* On a phone the bottom bar carries this. */}
        {desktop && (
          <Link
            to="/"
            aria-label="Parallax"
            className={cn(
              OB_CONTROL,
              "mr-1 inline-flex items-center gap-2 rounded-full border border-[var(--px-accent-border)] text-sm text-primary transition-colors hover:bg-[hsl(var(--sidebar-accent))]",
            )}
          >
            <ParallaxMark size={20} animate />
            <span>Parallax</span>
          </Link>
        )}
        {desktop ? <LibrarySwitcher {...switcher} /> : <LibrarySheet {...switcher} />}
        {rootId !== null && (
          <RefreshButton
            scanning={scanning}
            progress={progress}
            pending={scan.isPending}
            onRefresh={() => scan.mutate()}
          />
        )}
        <button
          type="button"
          onClick={onOpenSearch}
          data-ob-search-trigger
          aria-label="Search your library"
          className={cn(
            OB_CONTROL,
            OB_HEADER_CONTROL,
            "hidden gap-2 text-xs text-muted-foreground hover:text-foreground md:inline-flex",
          )}
        >
          <Search className="h-4 w-4 shrink-0" />
          <span className="hidden lg:inline">Search your library</span>
        </button>
        <Link
          to={LIBRARIES_SETTINGS_PATH}
          aria-label="Library settings"
          className={cn(
            OB_ICON_CONTROL,
            OB_HEADER_CONTROL,
            "inline-flex justify-center text-muted-foreground hover:text-foreground",
          )}
        >
          <Settings className="h-4 w-4" />
        </Link>
      </div>
    </header>
  );
}
