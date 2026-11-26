import { Suspense, useEffect } from "react";
import { Outlet } from "react-router";
import { PageSkeleton } from "@/components/Skeletons";
import { useAudioPlayer } from "@/hooks/observatory/useAudioPlayer";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import type { AudioEngine } from "@/lib/audio/engine";
import { cn } from "@/lib/utils";
import { AudioDockContainer } from "./AudioDockContainer";
import { AudioPlayerProvider } from "./AudioPlayerProvider";
import { ObservatoryBottomBar } from "./ObservatoryBottomBar";
import { ObservatoryHeader } from "./ObservatoryHeader";

// The search modal arrives with the search work; until then the triggers have nothing to open.
const openSearch = () => {};

/** Observatory's own shell: a fixed header, the page, a slot for the dock, and a bottom bar below `md`. */
export function ObservatoryLayout({ engine }: { engine?: AudioEngine }) {
  return (
    <AudioPlayerProvider engine={engine}>
      <Shell />
    </AudioPlayerProvider>
  );
}

function Shell() {
  const desktop = useMediaQuery("(min-width: 768px)");
  const hasDock = useAudioPlayer().current !== null;

  useEffect(() => {
    document.title = "Observatory · Parallax";
  }, []);

  return (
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
        // The phone bottom bar (and the dock above it) are fixed, so the page clears them itself.
        className={cn(
          "flex-1 overflow-y-auto outline-hidden",
          !desktop && (hasDock ? "pb-44" : "pb-16"),
        )}
      >
        <Suspense fallback={<PageSkeleton />}>
          <Outlet />
        </Suspense>
      </main>
      {/* Wide: in flow under the page. Phone: floats above the fixed 3.5rem bottom bar. */}
      <div
        data-slot="observatory-dock"
        className={cn(!desktop && "fixed inset-x-0 z-30")}
        style={!desktop ? { bottom: "calc(3.5rem + env(safe-area-inset-bottom))" } : undefined}
      >
        <AudioDockContainer />
      </div>
      {!desktop && <ObservatoryBottomBar onOpenSearch={openSearch} />}
    </div>
  );
}
