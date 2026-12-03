import { Suspense, useCallback, useEffect, useRef, type CSSProperties } from "react";
import { Outlet } from "react-router";
import { PageSkeleton } from "@/components/Skeletons";
import { useElementHeight } from "@/hooks/useElementHeight";
import { useSearchModal } from "@/hooks/observatory/useSearchModal";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import type { AudioEngine } from "@/lib/audio/engine";
import { cn } from "@/lib/utils";
import { useCurrentRoot } from "@/hooks/observatory/useCurrentRoot";
import { AudioDockContainer } from "./AudioDockContainer";
import { AudioPlayerProvider } from "./AudioPlayerProvider";
import { CurrentRootProvider } from "./CurrentRootProvider";
import { ObservatoryBottomBar } from "./ObservatoryBottomBar";
import { ObservatoryHeader } from "./ObservatoryHeader";
import { SearchModalContainer } from "./SearchModalContainer";

/** Observatory's own shell: a fixed header, the page, a slot for the dock, and a bottom bar below `md`. */
export function ObservatoryLayout({ engine }: { engine?: AudioEngine }) {
  return (
    <CurrentRootProvider>
      <AudioPlayerProvider engine={engine}>
        <Shell />
      </AudioPlayerProvider>
    </CurrentRootProvider>
  );
}

function Shell() {
  const desktop = useIsDesktop();
  // The dock's real height (0 while nothing is queued): the phone page pads itself by it.
  const [dockHeight, dockRef] = useElementHeight();
  const { open, openSearch, closeSearch } = useSearchModal();
  const { rootId, notice } = useCurrentRoot();
  const main = useRef<HTMLElement>(null);
  const focusPage = useCallback(() => main.current?.focus({ preventScroll: true }), []);

  useEffect(() => {
    document.title = "Observatory · Parallax";
  }, []);

  // The app's toasts live outside this shell: tell them how much the phone's dock covers.
  const dockRoom = desktop ? 0 : dockHeight;
  useEffect(() => {
    if (dockRoom === 0) return;
    const { style } = document.documentElement;
    style.setProperty("--dock-room", `${dockRoom}px`);
    return () => {
      style.removeProperty("--dock-room");
    };
  }, [dockRoom]);

  return (
    <div
      className="ob-shell flex h-dvh flex-col overflow-hidden bg-background"
      style={{ "--ob-dock-h": `${dockRoom}px` } as CSSProperties}
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-100 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >
        Skip to content
      </a>
      <ObservatoryHeader onOpenSearch={openSearch} />
      {notice && (
        <p
          role="status"
          className="shrink-0 border-b border-border bg-muted px-safe-4 py-2 text-xs text-muted-foreground"
        >
          {notice}
        </p>
      )}
      <main
        ref={main}
        id="main-content"
        tabIndex={-1}
        // The phone bottom bar (and the dock above it) are fixed, so the page clears them itself.
        // On the desktop layout only a tablet's home indicator is below, when no dock is there.
        className={cn(
          "flex-1 overflow-y-auto px-safe-0 outline-hidden",
          desktop && dockHeight === 0 && "pb-safe-0",
        )}
        style={
          desktop
            ? undefined
            : {
                paddingBottom:
                  "calc(var(--ob-bar-h) + var(--ob-dock-h) + env(safe-area-inset-bottom))",
              }
        }
      >
        <Suspense fallback={<PageSkeleton />}>
          <Outlet />
        </Suspense>
      </main>
      {/* Wide: in flow under the page. Phone: floats right above the fixed bottom bar (same height). */}
      <AudioDockContainer
        ref={dockRef}
        onStopped={focusPage}
        data-slot="observatory-dock"
        className={cn(!desktop && "fixed inset-x-0 z-30")}
        style={
          !desktop ? { bottom: "calc(var(--ob-bar-h) + env(safe-area-inset-bottom))" } : undefined
        }
      />
      {!desktop && <ObservatoryBottomBar onOpenSearch={openSearch} />}
      {open && rootId !== null && <SearchModalContainer rootId={rootId} onClose={closeSearch} />}
    </div>
  );
}
