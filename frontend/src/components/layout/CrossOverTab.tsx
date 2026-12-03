import type { ComponentType } from "react";
import { Link } from "react-router";
import { cn } from "@/lib/utils";
import { BOTTOM_TAB } from "./bottom-tab";

/**
 * The last item of a phone bottom bar: the way between Parallax and Observatory. A divider and the
 * accent set it apart from the sections of the side you are on.
 */
export function CrossOverTab({
  to,
  label,
  icon: Icon,
}: {
  to: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
}) {
  return (
    <Link
      to={to}
      className={cn(
        BOTTOM_TAB,
        "border-l border-[hsl(var(--sidebar-border))] text-primary hover:bg-[hsl(var(--sidebar-accent))]",
      )}
    >
      <Icon className="h-4 w-4 shrink-0" />
      {label}
    </Link>
  );
}
