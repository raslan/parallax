import type { ComponentType } from "react";
import { Link } from "react-router";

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
      className="flex min-h-11 flex-1 flex-col items-center justify-center gap-0.5 border-l border-[hsl(var(--sidebar-border))] text-3xs font-medium text-primary transition-colors hover:bg-[hsl(var(--sidebar-accent))]"
    >
      <Icon className="h-4 w-4 shrink-0" />
      {label}
    </Link>
  );
}
