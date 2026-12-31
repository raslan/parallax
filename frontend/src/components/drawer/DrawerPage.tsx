import { useRef, type ReactNode, type TouchEvent } from "react";
import { Maximize2, Minimize2, X } from "lucide-react";
import { IconButton } from "@/components/IconButton";
import { PanelSheetContent } from "@/components/PanelSheetContent";
import { StickySheetFooter } from "@/components/StickySheetFooter";
import { Sheet, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import type { useDrawer } from "@/hooks/useDrawer";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { cn } from "@/lib/utils";

const CLOSE_PX = 60;
const iconClass =
  "touch-target flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring";

/** Swiping a bottom sheet down by its header closes it; the sheet follows the finger. */
function useSwipeDown(onClose: () => void) {
  const startY = useRef(0);
  const sheetOf = (e: TouchEvent) => e.currentTarget.closest<HTMLElement>("[role='dialog']");
  const moved = (e: TouchEvent) =>
    Math.max(0, (e.changedTouches[0]?.clientY ?? startY.current) - startY.current);
  return {
    onTouchStart: (e: TouchEvent) => {
      startY.current = e.touches[0]?.clientY ?? 0;
    },
    onTouchMove: (e: TouchEvent) => {
      const sheet = sheetOf(e);
      if (sheet) sheet.style.translate = `0 ${moved(e)}px`;
    },
    onTouchEnd: (e: TouchEvent) => {
      const sheet = sheetOf(e);
      if (moved(e) > CLOSE_PX) onClose();
      else if (sheet) sheet.style.translate = "";
    },
  };
}

/**
 * A page (`children`) with its settings beside it, or over it where there is no room: a side
 * panel, and on a phone a bottom sheet. The page stays usable either way, so what the settings
 * would do to the files shows while they change.
 */
export function DrawerPage({
  drawer,
  title,
  description,
  settings,
  footer,
  children,
}: {
  drawer: ReturnType<typeof useDrawer>;
  title: string;
  description: string;
  settings: ReactNode;
  /** Stays in view under the settings. */
  footer?: ReactNode;
  children: ReactNode;
}) {
  const { docked, open, setOpen, wide, setWide } = drawer;
  const desktop = useIsDesktop();
  const swipe = useSwipeDown(() => setOpen(false));
  const body = (
    <div className="@container/drawer space-y-3">
      {docked ? (
        <p className="text-xs text-muted-foreground">{description}</p>
      ) : (
        <SheetDescription>{description}</SheetDescription>
      )}
      {settings}
      {footer && !desktop && <div className="mt-4">{footer}</div>}
    </div>
  );
  const sizeButton = (
    <IconButton
      label={wide ? "Narrower" : "Wider"}
      onClick={() => setWide(!wide)}
      className={iconClass}
    >
      {wide ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
    </IconButton>
  );

  if (docked) {
    return (
      <div className="flex items-start gap-6">
        <div className="min-w-0 flex-1">{children}</div>
        {open && (
          <aside
            aria-label={title}
            className={cn(
              "sticky top-4 z-20 flex h-[calc(100dvh-var(--app-header-h)-2rem)] shrink-0 flex-col overflow-hidden rounded-xl border bg-card animate-in fade-in slide-in-from-right-8 transition-[width] duration-200 ease-out",
              wide ? "w-[min(46rem,50%)]" : "w-100",
            )}
          >
            <header className="flex items-center gap-1 border-b px-4 py-2.5">
              <h2 className="flex-1 text-sm font-semibold">{title}</h2>
              {sizeButton}
              <IconButton
                label="Close options"
                onClick={() => setOpen(false)}
                className={iconClass}
              >
                <X className="h-4 w-4" />
              </IconButton>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">{body}</div>
            {footer && <div className="border-t p-3">{footer}</div>}
          </aside>
        )}
      </div>
    );
  }

  return (
    <>
      {children}
      <Sheet open={open} onOpenChange={setOpen} modal={false}>
        <PanelSheetContent
          overlay={false}
          // It closes when asked to, not when the files behind it are used. Another sheet
          // opening takes its place, though.
          onInteractOutside={(e) => {
            const at = e.target as Element | null;
            if (!at?.closest("[aria-haspopup='dialog']")) e.preventDefault();
          }}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement).focus();
          }}
          className={cn(
            "gap-3 bg-card max-w-[92vw]",
            wide ? "w-[46rem] sm:w-[46rem]" : "w-104 sm:w-104",
          )}
        >
          <div
            className="flex items-center gap-1 pr-8 max-md:touch-none"
            {...(desktop ? {} : swipe)}
          >
            <SheetTitle className="flex-1 py-1">{title}</SheetTitle>
            {desktop && sizeButton}
          </div>
          {body}
          {/* On a phone it would leave the settings no room, so there it follows them. */}
          {footer && desktop && (
            <StickySheetFooter className="bg-card [@media(max-height:600px)]:static">
              {footer}
            </StickySheetFooter>
          )}
        </PanelSheetContent>
      </Sheet>
    </>
  );
}
