import { Fragment, useEffect, useRef } from "react";
import { NavLink, useLocation } from "react-router";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { IconButton } from "@/components/IconButton";
import { usePeek } from "@/hooks/usePeek";
import { usePlaceLink } from "@/hooks/usePlaceLink";
import { setSidebarCollapsed, useSidebarCollapsed } from "@/hooks/useSidebarCollapsed";
import { cn } from "@/lib/utils";
import { groupedItems, useSectionNav } from "./nav-config";
import { NavGroupHeading } from "./NavGroupHeading";
import { SettingsLinks } from "./SettingsLinks";

function navClass(isActive: boolean) {
  return cn(
    "flex items-center gap-3 whitespace-nowrap rounded-md px-3 py-2 text-sm transition-colors",
    isActive
      ? "bg-primary/10 text-primary font-medium"
      : "text-muted-foreground hover:bg-[hsl(var(--sidebar-accent))] hover:text-foreground",
  );
}

/** Opens the sidebar when another area is entered: its icons are not the ones known so far. */
function useOpenForArea(area: string | null) {
  const last = useRef(area);
  useEffect(() => {
    if (area === null || area === last.current) return;
    if (last.current !== null) setSidebarCollapsed(false);
    last.current = area;
  }, [area]);
}

/**
 * The pages of the open area. Collapsed it is a rail of icons, which opens over the page for a
 * look, without moving it. Its button stays in one place, so it never leaves the mouse on it.
 */
export function Sidebar({ className }: { className?: string }) {
  const { items, section, activeTab } = useSectionNav();
  const placeLink = usePlaceLink();
  const collapsed = useSidebarCollapsed();
  const peek = usePeek();
  const onSettings = useLocation().pathname === "/settings";
  useOpenForArea(onSettings ? "settings" : activeTab);
  const wide = !collapsed || peek.open;
  const Toggle = collapsed ? PanelLeftOpen : PanelLeftClose;
  const label = cn("transition-opacity", !wide && "opacity-0");

  return (
    <div
      className={cn(
        // z-index is animated too, so the page's own bars (z-30) stay under it until it has closed.
        "relative h-full shrink-0 transition-[width,z-index] duration-200 ease-out",
        collapsed ? "w-14" : "w-56",
        wide && collapsed ? "z-40" : "z-30",
        className,
      )}
    >
      <aside
        data-wide={wide}
        {...peek.handlers}
        className={cn(
          "absolute inset-y-0 left-0 flex flex-col overflow-hidden border-r bg-[hsl(var(--sidebar))] border-[hsl(var(--sidebar-border))] pb-safe-0 transition-[width,box-shadow] duration-200 ease-out",
          wide ? "w-56" : "w-14",
          wide && collapsed && "shadow-xl",
        )}
      >
        <div className="flex items-center px-2 pt-2">
          <IconButton
            label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            onClick={() => {
              peek.close();
              setSidebarCollapsed(!collapsed);
            }}
            className="flex h-9 w-10 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-[hsl(var(--sidebar-accent))] hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:h-11"
          >
            <Toggle className="h-4 w-4" />
          </IconButton>
          <p className={cn("truncate text-sm font-medium", label)}>
            {onSettings ? "Settings" : section.label}
          </p>
        </div>

        <nav
          aria-label={onSettings ? "Settings sections" : "Pages"}
          className="flex-1 overflow-x-hidden overflow-y-auto px-2 pt-1.5 pb-3"
        >
          <div className="space-y-0.5">
            {onSettings ? (
              <SettingsLinks rowClass={navClass} collapsed={!wide} />
            ) : (
              groupedItems(items).map(({ group, items: run }) => (
                <Fragment key={group ?? ""}>
                  {group && <NavGroupHeading collapsed={!wide}>{group}</NavGroupHeading>}
                  {run.map(({ to, icon: Icon, label: name }) => (
                    <NavLink
                      key={to}
                      to={placeLink(to)}
                      className={({ isActive }) => navClass(isActive)}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className={label}>{name}</span>
                    </NavLink>
                  ))}
                </Fragment>
              ))
            )}
          </div>
        </nav>

        <p
          className={cn(
            "truncate px-4 py-3 text-3xs text-muted-foreground tabular-nums",
            !wide && "invisible",
          )}
        >
          {import.meta.env.VITE_APP_VERSION ?? "dev"}
        </p>
      </aside>
    </div>
  );
}
