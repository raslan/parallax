import type { ReactNode } from "react";
import { Link } from "react-router";
import { cn } from "@/lib/utils";
import { BOTTOM_TAB } from "./bottom-tab";

/**
 * The last item of a phone bottom bar: the way between Parallax and Observatory. A divider and the
 * accent set it apart from the sections of the side you are on.
 */
export function CrossOverTab({ to, label, mark }: { to: string; label: string; mark: ReactNode }) {
  return (
    <Link
      to={to}
      className={cn(
        BOTTOM_TAB,
        "border-l border-[hsl(var(--sidebar-border))] text-primary hover:bg-[hsl(var(--sidebar-accent))]",
      )}
    >
      {/* A mark has space around its letter: it overhangs the icon row so labels stay level. */}
      <span className="flex h-4 items-center">{mark}</span>
      {label}
    </Link>
  );
}
