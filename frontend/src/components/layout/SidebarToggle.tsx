import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { IconButton } from "@/components/IconButton";
import { setSidebarCollapsed, useSidebarCollapsed } from "@/hooks/useSidebarCollapsed";

/** Collapses the sidebar to icons and back. At the header's left, over the icons it leaves. */
export function SidebarToggle() {
  const collapsed = useSidebarCollapsed();
  const Icon = collapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <IconButton
      label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
      aria-expanded={!collapsed}
      onClick={() => setSidebarCollapsed(!collapsed)}
      className="-ml-2 flex h-9 w-10 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-[hsl(var(--sidebar-accent))] hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:h-11"
    >
      <Icon className="h-4 w-4" />
    </IconButton>
  );
}
