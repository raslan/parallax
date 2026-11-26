import { Suspense, useEffect } from "react";
import { Outlet } from "react-router";
import { PageSkeleton } from "@/components/Skeletons";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import { AudioPlayerProvider } from "./AudioPlayerProvider";
import { ObservatoryBottomBar } from "./ObservatoryBottomBar";
import { ObservatoryHeader } from "./ObservatoryHeader";

// The search modal arrives with the search work; until then the triggers have nothing to open.
const openSearch = () => {};

/** Observatory's own shell: a fixed header, the page, a slot for the dock, and a bottom bar below `md`. */
export function ObservatoryLayout() {
  const desktop = useMediaQuery("(min-width: 768px)");

  useEffect(() => {
    document.title = "Observatory · Parallax";
  }, []);

  return (
    <AudioPlayerProvider>
      <div className="ob-shell flex h-dvh flex-col overflow-hidden bg-background">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-100 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
        >
          Skip to content
        </a>
        <ObservatoryHeader onOpenSearch={openSearch} />
        <main
          id="main-content"
          tabIndex={-1}
          className={cn("flex-1 overflow-y-auto outline-hidden", !desktop && "pb-16")}
        >
          <Suspense fallback={<PageSkeleton />}>
            <Outlet />
          </Suspense>
        </main>
        <div data-slot="observatory-dock" />
        {!desktop && <ObservatoryBottomBar onOpenSearch={openSearch} />}
      </div>
    </AudioPlayerProvider>
  );
}
