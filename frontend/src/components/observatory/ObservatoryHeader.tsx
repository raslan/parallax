import { Link, useLocation } from "react-router";
import { Search } from "lucide-react";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { ObservatoryMark } from "./ObservatoryMark";
import { ParallaxMark } from "./ParallaxMark";
import { OBSERVATORY_TABS, observatoryTab } from "./observatory-nav";

/** Fixed 56px bar in the shape of Parallax's own header: mark and name, sliding tabs, search, and the way back. */
export function ObservatoryHeader({ onOpenSearch }: { onOpenSearch: () => void }) {
  const active = observatoryTab(useLocation().pathname);
  const n = OBSERVATORY_TABS.length;
  const activeIdx = OBSERVATORY_TABS.findIndex((t) => t.id === active);
  const pct = 100 / n;

  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-[hsl(var(--sidebar-border))] bg-[hsl(var(--sidebar))] px-4">
      <Link to="/observatory" aria-label="Observatory home" className="flex items-center gap-2.5">
        <ObservatoryMark size={26} animate />
        <span className="text-sm font-semibold tracking-tight text-foreground">Observatory</span>
      </Link>

      <Separator
        orientation="vertical"
        className="mx-1 hidden h-6 bg-[hsl(var(--sidebar-border))] md:block"
      />

      <nav
        className="relative hidden min-w-0 flex-1 items-center md:flex"
        style={{ maxWidth: `${n * 8}rem` }}
        aria-label="Observatory tabs"
      >
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 left-0 my-auto h-8 rounded-md bg-primary/10 transition-[transform,opacity] duration-300 ease-out"
          style={{
            width: `${pct}%`,
            transform: `translateX(${Math.max(activeIdx, 0) * 100}%)`,
          }}
        />
        {OBSERVATORY_TABS.map((t) => (
          <Link
            key={t.id}
            to={t.to}
            data-active={String(active === t.id)}
            aria-current={active === t.id ? "page" : undefined}
            style={{ width: `${pct}%` }}
            className={cn(
              "relative z-10 flex min-h-11 items-center justify-center gap-2 rounded-md px-3 py-1.5 text-sm transition-colors",
              active === t.id
                ? "font-medium text-primary"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <t.icon className="h-4 w-4 shrink-0" />
            {t.label}
          </Link>
        ))}
      </nav>

      <div className="ml-auto flex items-center gap-2">
        <button
          type="button"
          onClick={onOpenSearch}
          data-ob-search-trigger
          aria-label="Search your library"
          className="hidden min-h-9 min-w-48 items-center gap-2 rounded-full border border-border px-4 text-xs text-muted-foreground transition-colors hover:bg-[hsl(var(--sidebar-accent))] hover:text-foreground md:inline-flex"
        >
          <Search className="h-4 w-4 shrink-0" />
          Search your library
        </button>
        <Link
          to="/"
          aria-label="Parallax"
          className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[var(--px-accent-border)] px-2 text-sm md:min-h-9 text-primary transition-colors hover:bg-[hsl(var(--sidebar-accent))] md:px-3.5 md:pl-2.5"
        >
          <ParallaxMark size={20} animate />
          <span className="hidden md:inline">Parallax</span>
        </Link>
      </div>
    </header>
  );
}
