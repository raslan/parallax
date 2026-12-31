import { cn } from "@/lib/utils";

/** `collapsed` leaves a line in the same room, so nothing under it moves as the sidebar opens. */
export function NavGroupHeading({
  collapsed = false,
  children,
}: {
  collapsed?: boolean;
  children: string;
}) {
  return (
    <p className="relative px-3 pb-1 pt-3 text-3xs font-medium uppercase tracking-widest text-muted-foreground first:pt-0">
      <span className={cn("transition-opacity", collapsed && "opacity-0")}>{children}</span>
      {collapsed && (
        <span
          aria-hidden
          className="absolute inset-x-3 top-1/2 border-t border-[hsl(var(--sidebar-border))]"
        />
      )}
    </p>
  );
}
