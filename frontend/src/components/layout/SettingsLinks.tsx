import { Link, useLocation } from "react-router";
import { cn } from "@/lib/utils";
import { RailItem } from "./RailItem";
import { SETTINGS_SECTIONS, useSettingsSection } from "./settings-nav";

/** The Settings sections as a list, for the sidebar and the phone's slide-out. */
export function SettingsLinks({
  rowClass,
  onSelect,
  collapsed = false,
}: {
  rowClass: (isActive: boolean) => string;
  onSelect?: () => void;
  /** Icons only, as the narrowed sidebar shows them. */
  collapsed?: boolean;
}) {
  const section = useSettingsSection();
  // The phone's list also opens from other pages, where no section is the open one.
  const openId = useLocation().pathname === "/settings" ? section.id : null;

  return SETTINGS_SECTIONS.map(({ id, label, icon: Icon }) => (
    // Not NavLink: it ignores the query, so it would mark every section as the open one.
    <RailItem key={id} label={label} collapsed={collapsed}>
      <Link
        to={`/settings?tab=${id}`}
        onClick={onSelect}
        aria-current={id === openId ? "page" : undefined}
        className={rowClass(id === openId)}
      >
        <Icon className="h-4 w-4 shrink-0" />
        <span className={cn(collapsed && "sr-only")}>{label}</span>
      </Link>
    </RailItem>
  ));
}
