import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/Tip";
import { useElementHeight } from "@/hooks/useElementHeight";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { formatSize } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * What leads a result in the bar's summary. On desktop it joins it to the current size on the
 * same line; on a phone the result starts a line of its own, where a bare arrow says nothing.
 */
export function SelectionResultLead() {
  return useIsDesktop() ? (
    <span aria-hidden className="text-muted-foreground">
      →
    </span>
  ) : (
    <span className="text-muted-foreground">after:</span>
  );
}

/**
 * The bulk-action bar for a selection: pinned to the bottom of the viewport
 * (clear of the mobile tab bar) while anything is selected, so the actions stay
 * in reach however far the list is scrolled. Pass the page's actions as children.
 *
 * Its height varies with what is in it, so it publishes the room it covers as
 * `--selection-bar-room`; the phone's `main` ends that much higher, and the last
 * row of a page can be scrolled clear of the bar.
 */
export function SelectionBar({
  count,
  bytes,
  summary,
  onClear,
  onSelectAll,
  selectAllDisabled,
  crowded = false,
  children,
}: {
  /** Puts Select all ahead of the page's actions. */
  onSelectAll?: () => void;
  selectAllDisabled?: boolean;
  /**
   * Too many actions for one line on a narrow desktop layout (a tablet): there they take a row
   * of their own under the count and Clear, instead of wrapping one or two off the end.
   */
  crowded?: boolean;
  count: number;
  bytes?: number;
  /**
   * What the action will do to the selection (e.g. "→ 15 GB −59%", led by `SelectionResultLead`),
   * between the count and the buttons.
   */
  summary?: ReactNode;
  onClear: () => void;
  children: ReactNode;
}) {
  const [height, barRef] = useElementHeight();
  const isDesktop = useIsDesktop();
  const isWide = useMediaQuery("(min-width: 1024px)");
  const split = crowded && isDesktop && !isWide;
  useEffect(() => {
    if (height === 0) return;
    const { style } = document.documentElement;
    style.setProperty("--selection-bar-room", `calc(${height}px + 1.5rem)`);
    return () => {
      style.removeProperty("--selection-bar-room");
    };
  }, [height]);

  if (count === 0) return null;
  const actions = (
    <>
      {onSelectAll && (
        <Button variant="outline" size="sm" disabled={selectAllDisabled} onClick={onSelectAll}>
          Select all
        </Button>
      )}
      {children}
    </>
  );
  const status = (
    <span
      className={cn(
        "text-sm font-medium tabular-nums",
        !isDesktop && "grow sm:shrink-0 sm:grow-0",
        split && "mr-auto",
      )}
      role="status"
    >
      {count} selected{bytes ? ` · ${formatSize(bytes)}` : ""}
    </span>
  );
  const clear = (
    <Tip label="Clear the selection (files are not touched)">
      {isDesktop ? (
        <Button size="sm" variant="ghost" onClick={onClear} className="px-2">
          <X className="mr-1 h-3.5 w-3.5" />
          Clear
        </Button>
      ) : (
        <Button
          size="icon"
          variant="outline"
          onClick={onClear}
          aria-label="Clear"
          // Last in a one-line bar (a phone on its side), which keeps it at the right end.
          className="shrink-0 pointer-coarse:size-11 sm:order-last"
        >
          <X className="h-4 w-4" />
        </Button>
      )}
    </Tip>
  );
  return (
    <div
      ref={barRef}
      role="region"
      aria-label="Selection actions"
      // One line as wide as its content; content wider than the screen wraps, so no action
      // is ever pushed off it.
      className={cn(
        "fixed inset-x-safe-4 bottom-[calc(var(--bottom-nav-h)+1.5rem)] z-30 flex animate-slide-up-fade md:inset-x-auto md:left-1/2 md:w-max md:max-w-[calc(100vw-2rem)] md:-translate-x-1/2 flex-wrap items-center justify-center gap-x-3 gap-y-0.5 md:gap-y-2 rounded-xl border-2 border-primary/60 bg-popover px-4 py-2 md:py-2.5 shadow-2xl ring-4 ring-primary/10 pointer-coarse:[&_button]:min-h-11",
        !isDesktop && "sm:flex-nowrap",
      )}
    >
      {/* On a narrow phone the count and Clear take the first row, and under them the summary
          starts on the count's edge and the actions end on Clear's. A wide one (on its side) puts
          the two between count and Clear. Actions that get a line to themselves fill it. */}
      {split ? (
        <>
          {status}
          {summary}
          {clear}
          <div className="flex basis-full gap-x-3 *:grow">{actions}</div>
        </>
      ) : isDesktop ? (
        <>
          {status}
          {summary}
          {actions}
          {clear}
        </>
      ) : (
        <>
          {status}
          {clear}
          <div className="flex basis-full flex-wrap items-center gap-x-3 gap-y-2 sm:min-w-0 sm:grow sm:basis-0">
            {summary && (
              // Takes the row's spare width, so actions beside it stay their own size.
              <div className="flex min-w-0 grow-[999] flex-wrap items-center gap-x-3 gap-y-1.5 empty:hidden sm:basis-0">
                {summary}
              </div>
            )}
            <div className="ml-auto flex flex-wrap justify-end gap-x-3 gap-y-2 *:grow max-sm:grow">
              {actions}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
