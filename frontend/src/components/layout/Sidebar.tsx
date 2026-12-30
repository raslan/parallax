import { Fragment } from "react";
import { NavLink, useLocation } from "react-router";
import { usePlaceLink } from "@/hooks/usePlaceLink";
import { cn } from "@/lib/utils";
import { groupedItems, useSectionNav } from "./nav-config";
import { NavGroupHeading } from "./NavGroupHeading";
import { SettingsLinks } from "./SettingsLinks";

function navClass(isActive: boolean) {
  return cn(
    "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
    isActive
      ? "bg-primary/10 text-primary font-medium"
      : "text-muted-foreground hover:bg-[hsl(var(--sidebar-accent))] hover:text-foreground",
  );
}

export function Sidebar({ className }: { className?: string }) {
  const { items } = useSectionNav();
  const placeLink = usePlaceLink();
  const onSettings = useLocation().pathname === "/settings";

  return (
    <aside
      className={cn(
        "flex h-full w-56 flex-col border-r bg-[hsl(var(--sidebar))] border-[hsl(var(--sidebar-border))] pb-safe-0",
        className,
      )}
    >
      <nav
        aria-label={onSettings ? "Settings sections" : "Pages"}
        className="flex-1 overflow-y-auto px-2 py-3"
      >
        <div className="space-y-0.5">
          {onSettings ? (
            <SettingsLinks rowClass={navClass} />
          ) : (
            groupedItems(items).map(({ group, items: run }) => (
              <Fragment key={group ?? ""}>
                {group && <NavGroupHeading>{group}</NavGroupHeading>}
                {run.map(({ to, icon: Icon, label }) => (
                  <NavLink
                    key={to}
                    to={placeLink(to)}
                    className={({ isActive }) => navClass(isActive)}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {label}
                  </NavLink>
                ))}
              </Fragment>
            ))
          )}
        </div>
      </nav>

      <div className="px-4 py-3">
        <span className="text-3xs text-muted-foreground tabular-nums">
          {import.meta.env.VITE_APP_VERSION ?? "dev"}
        </span>
      </div>
    </aside>
  );
}
