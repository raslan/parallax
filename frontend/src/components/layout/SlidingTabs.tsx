import { Link } from "react-router";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SlidingTab {
  id: string;
  label: string;
  to: string;
  icon: LucideIcon;
}

/**
 * The header's section tabs: equal-width links with a highlight that slides under the active
 * one. Parallax's header and Observatory's use this one component, so they cannot drift.
 * `activeId` need not match a tab (a page outside every section): the highlight then fades out.
 * `iconOnlyBelowLg` hides the labels on narrower screens (each link keeps its `aria-label`).
 */
export function SlidingTabs({
  tabs,
  activeId,
  label,
  iconOnlyBelowLg = false,
}: {
  tabs: readonly SlidingTab[];
  activeId: string | null;
  /** Names the `<nav>` landmark when the page has more than one. */
  label?: string;
  iconOnlyBelowLg?: boolean;
}) {
  const n = tabs.length;
  const activeIdx = tabs.findIndex((t) => t.id === activeId);
  const pct = 100 / n;

  return (
    <nav
      className="relative hidden min-w-0 flex-1 items-center md:flex"
      style={{ maxWidth: `${n * 8}rem` }}
      aria-label={label}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-0 my-auto h-8 rounded-md bg-primary/10 transition-[transform,opacity] duration-300 ease-out"
        style={{
          width: `${pct}%`,
          transform: `translateX(${Math.max(activeIdx, 0) * 100}%)`,
          opacity: activeIdx < 0 ? 0 : 1,
        }}
      />
      {tabs.map((t) => (
        <Link
          key={t.id}
          to={t.to}
          aria-label={iconOnlyBelowLg ? t.label : undefined}
          data-active={String(activeId === t.id)}
          aria-current={activeId === t.id ? "page" : undefined}
          style={{ width: `${pct}%` }}
          className={cn(
            "relative z-10 flex min-h-11 items-center justify-center gap-2 rounded-md px-3 py-1.5 text-sm transition-colors",
            activeId === t.id
              ? "font-medium text-primary"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <t.icon className="h-4 w-4 shrink-0" />
          <span className={cn(iconOnlyBelowLg && "hidden lg:inline")}>{t.label}</span>
        </Link>
      ))}
    </nav>
  );
}
