import { Fragment } from "react";
import { NavLink, useLocation } from "react-router";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { IconButton } from "@/components/IconButton";
import { usePlaceLink } from "@/hooks/usePlaceLink";
import { useSidebarCollapsed } from "@/hooks/useSidebarCollapsed";
import { cn } from "@/lib/utils";
import { groupedItems, useSectionNav } from "./nav-config";
import { NavGroupHeading } from "./NavGroupHeading";
import { RailItem } from "./RailItem";
import { SettingsLinks } from "./SettingsLinks";

function navClass(isActive: boolean) {
  return cn(
    "flex items-center gap-3 whitespace-nowrap rounded-md px-3 py-2 text-sm transition-colors",
    isActive
      ? "bg-primary/10 text-primary font-medium"
      : "text-muted-foreground hover:bg-[hsl(var(--sidebar-accent))] hover:text-foreground",
  );
}

export function Sidebar({ className }: { className?: string }) {
  const { items } = useSectionNav();
  const placeLink = usePlaceLink();
  const [collapsed, setCollapsed] = useSidebarCollapsed();
  const Toggle = collapsed ? PanelLeftOpen : PanelLeftClose;
  const onSettings = useLocation().pathname === "/settings";

  return (
    <aside
      className={cn(
        "flex h-full shrink-0 flex-col overflow-hidden border-r bg-[hsl(var(--sidebar))] border-[hsl(var(--sidebar-border))] pb-safe-0 transition-[width] duration-200 ease-out",
        collapsed ? "w-14" : "w-56",
        className,
      )}
    >
      <nav
        aria-label={onSettings ? "Settings sections" : "Pages"}
        className="flex-1 overflow-x-hidden overflow-y-auto px-2 py-3"
      >
        <div className="space-y-0.5">
          {onSettings ? (
            <SettingsLinks rowClass={navClass} collapsed={collapsed} />
          ) : (
            groupedItems(items).map(({ group, items: run }, i) => (
              <Fragment key={group ?? ""}>
                {group && !collapsed && <NavGroupHeading>{group}</NavGroupHeading>}
                {collapsed && i > 0 && (
                  <hr className="mx-3 my-2 border-[hsl(var(--sidebar-border))]" />
                )}
                {run.map(({ to, icon: Icon, label }) => (
                  <RailItem key={to} label={label} collapsed={collapsed}>
                    <NavLink to={placeLink(to)} className={({ isActive }) => navClass(isActive)}>
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className={cn(collapsed && "sr-only")}>{label}</span>
                    </NavLink>
                  </RailItem>
                ))}
              </Fragment>
            ))
          )}
        </div>
      </nav>

      <div className="flex items-center justify-between gap-2 px-2 py-2">
        {!collapsed && (
          <span className="min-w-0 truncate pl-2 text-3xs text-muted-foreground tabular-nums">
            {import.meta.env.VITE_APP_VERSION ?? "dev"}
          </span>
        )}
        <IconButton
          label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!collapsed}
          onClick={() => setCollapsed(!collapsed)}
          className="flex h-9 w-10 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-[hsl(var(--sidebar-accent))] hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:h-11"
        >
          <Toggle className="h-4 w-4" />
        </IconButton>
      </div>
    </aside>
  );
}
