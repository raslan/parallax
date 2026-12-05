import { Link, useLocation } from "react-router";
import { Search } from "lucide-react";
import { BOTTOM_TAB } from "@/components/layout/bottom-tab";
import { CrossOverTab } from "@/components/layout/CrossOverTab";
import { cn } from "@/lib/utils";
import { useCurrentRoot } from "@/hooks/observatory/useCurrentRoot";
import { observatoryTab, observatoryTabs } from "./observatory-nav";
import { ParallaxMark } from "./ParallaxMark";

/** Small-screen bar: Library, Folders, Audio, Search and the way back, all within thumb reach. */
export function ObservatoryBottomBar({ onOpenSearch }: { onOpenSearch: () => void }) {
  const active = observatoryTab(useLocation().pathname);
  const { rootId } = useCurrentRoot();

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 flex h-[calc(var(--ob-bar-h)+env(safe-area-inset-bottom))] items-stretch border-t border-[hsl(var(--sidebar-border))] bg-[hsl(var(--sidebar))] px-safe-0 pb-safe-0"
      aria-label="Observatory sections"
    >
      {observatoryTabs(rootId).map((t) => (
        <Link
          key={t.id}
          to={t.to}
          data-active={String(active === t.id)}
          aria-current={active === t.id ? "page" : undefined}
          className={cn(
            BOTTOM_TAB,
            active === t.id ? "text-primary" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <t.icon className="h-4 w-4 shrink-0" />
          {t.label}
        </Link>
      ))}
      <button
        type="button"
        onClick={onOpenSearch}
        data-ob-search-trigger
        className={cn(BOTTOM_TAB, "text-muted-foreground hover:text-foreground")}
      >
        <Search className="h-4 w-4 shrink-0" />
        Search
      </button>
      <CrossOverTab to="/" label="Parallax" mark={<ParallaxMark size={24} animate />} />
    </nav>
  );
}
