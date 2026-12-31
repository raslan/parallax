import { Link, NavLink, useLocation } from "react-router";
import { Search, Settings } from "lucide-react";
import { ParallaxLogo } from "@/components/ParallaxLogo";
import { ObservatoryMark } from "@/components/observatory/ObservatoryMark";
import { Separator } from "@/components/ui/separator";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { usePlaceLink } from "@/hooks/usePlaceLink";
import { SECTIONS, useSectionNav } from "./nav-config";
import { JobsMenu } from "./JobsMenu";
import { SidebarToggle } from "./SidebarToggle";
import { SlidingTabs } from "./SlidingTabs";
import { UserMenu } from "./UserMenu";
import { cn } from "@/lib/utils";

const SECTION_TABS = SECTIONS.map((s) => ({
  id: s.id,
  label: s.label,
  to: s.items[0]!.to,
  icon: s.icon,
}));

const settingsClass = (isActive: boolean) =>
  cn(
    "inline-flex min-h-11 min-w-11 items-center justify-center rounded-md transition-colors",
    isActive
      ? "text-primary"
      : "text-muted-foreground hover:bg-[hsl(var(--sidebar-accent))] hover:text-foreground",
  );

/** @public */
export function Header({
  onOpenPalette,
  onOpenSettings,
}: { onOpenPalette?: () => void; onOpenSettings?: () => void } = {}) {
  const { activeTab } = useSectionNav();
  const desktop = useIsDesktop();
  const placeLink = usePlaceLink();
  const tabs = SECTION_TABS.map((t) => ({ ...t, to: placeLink(t.to) }));
  const onSettingsPage = useLocation().pathname === "/settings";
  return (
    <header className="app-header flex shrink-0 items-center gap-3 border-b bg-[hsl(var(--sidebar))] border-[hsl(var(--sidebar-border))]">
      {desktop && <SidebarToggle />}
      <Link to="/" aria-label="Parallax home" className="touch-target flex items-center gap-2.5">
        <ParallaxLogo className="h-5 w-5 shrink-0" />
        <span className="hidden text-sm font-semibold tracking-tight text-foreground sm:inline">
          Parallax
        </span>
      </Link>

      <Separator
        orientation="vertical"
        className="mx-1 hidden h-6 bg-[hsl(var(--sidebar-border))] md:block"
      />

      <SlidingTabs tabs={tabs} activeId={activeTab} label="Sections" iconOnlyBelowLg />

      <div className="ml-auto flex items-center gap-1">
        {onOpenPalette && (
          <button
            type="button"
            onClick={onOpenPalette}
            aria-label="Search pages and actions"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-2.5 pointer-coarse:min-w-11 text-muted-foreground transition-colors hover:bg-[hsl(var(--sidebar-accent))] hover:text-foreground"
          >
            <Search className="h-4 w-4" />
            <kbd className="hidden rounded border border-border px-1.5 py-0.5 font-mono text-3xs lg:inline">
              ⌘K
            </kbd>
          </button>
        )}
        {/* On a phone the bottom bar carries this. */}
        {desktop && (
          <Link
            to="/observatory"
            aria-label="Observatory"
            className="group inline-flex min-h-9 items-center gap-2 rounded-full border border-[var(--px-accent-border)] px-3.5 pl-2.5 text-sm text-primary transition-colors hover:bg-[hsl(var(--sidebar-accent))]"
          >
            <ObservatoryMark size={18} animate />
            <span>Observatory</span>
          </Link>
        )}
        <JobsMenu />
        {/* A phone has no sidebar, so the gear opens the list of sections instead. */}
        {!desktop && onOpenSettings ? (
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Settings"
            className={settingsClass(onSettingsPage)}
          >
            <Settings className="h-4 w-4" />
          </button>
        ) : (
          <NavLink
            to="/settings"
            aria-label="Settings"
            className={({ isActive }) => settingsClass(isActive)}
          >
            <Settings className="h-4 w-4" />
          </NavLink>
        )}
        <UserMenu />
      </div>
    </header>
  );
}
