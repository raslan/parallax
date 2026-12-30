import { useEffect, type ReactNode } from "react";
import { CheckSquare, ListChecks, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useElementHeight } from "@/hooks/useElementHeight";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { formatSize } from "@/lib/format";
import { cn } from "@/lib/utils";

const TOUCH = "pointer-coarse:h-11";

/**
 * A page's selection and its action, over the files and always in view. On a phone the settings
 * and the action sit in a strip above the bottom bar instead, and this publishes the strip's
 * height as `--selection-bar-room`, so the last files scroll clear of it.
 */
export function ActionRow({
  count,
  bytes,
  summary,
  selecting,
  onStart,
  onStop,
  onAll,
  onNone,
  onInvert,
  allDisabled = false,
  onSmart,
  extra,
  notice,
  settings,
  children,
}: {
  count: number;
  bytes?: number;
  /** What the action will do to the selection ("→ 15 GB −59%"). */
  summary?: ReactNode;
  selecting: boolean;
  onStart: () => void;
  onStop: () => void;
  onAll: () => void;
  onNone: () => void;
  onInvert?: () => void;
  allDisabled?: boolean;
  onSmart?: () => void;
  /** A page's own way of selecting. */
  extra?: ReactNode;
  /** One line under the row about the selection, with its fix. */
  notice?: ReactNode;
  settings?: { label: string; value: string; onOpen: () => void; hidden: boolean };
  /** The page's action button or buttons. */
  children?: ReactNode;
}) {
  const desktop = useIsDesktop();
  const [stripHeight, stripRef] = useElementHeight();
  useEffect(() => {
    if (stripHeight === 0) return;
    const { style } = document.documentElement;
    style.setProperty("--selection-bar-room", `${stripHeight}px`);
    return () => {
      style.removeProperty("--selection-bar-room");
    };
  }, [stripHeight]);

  const quiet = (label: string, onClick: () => void, disabled = false, icon?: ReactNode) => (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={onClick}
      disabled={disabled}
      className={TOUCH}
    >
      {icon}
      {label}
    </Button>
  );
  const smart =
    onSmart && quiet("Smart select", onSmart, false, <ListChecks className="mr-1.5 h-3.5 w-3.5" />);
  const done = quiet("Done", onStop);
  const status = (
    <div role="status" className="min-w-0 text-sm tabular-nums">
      {selecting && (
        <span className="flex animate-fade-in flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="font-medium">
            {count.toLocaleString()} selected{bytes ? ` · ${formatSize(bytes)}` : ""}
          </span>
          {/* The open settings drawer says it too, and the row needs the room beside it. */}
          {count > 0 && !settings?.hidden && summary}
        </span>
      )}
    </div>
  );
  const picks = (
    <>
      {quiet("All", onAll, allDisabled)}
      {quiet("None", onNone, count === 0)}
      {onInvert && quiet("Invert", onInvert)}
      {extra}
      {smart}
    </>
  );

  const settingsButton = settings && !settings.hidden && (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-haspopup="dialog"
      title={settings.value}
      onClick={settings.onOpen}
      className={cn(TOUCH, "min-w-0 shrink justify-start gap-1.5 max-md:flex-1")}
    >
      <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
      <span className="shrink-0">{settings.label}</span>
      <span className="min-w-0 truncate font-normal text-muted-foreground">{settings.value}</span>
    </Button>
  );

  const noticeLine = notice && (
    <div className="order-4 basis-full space-y-2 text-xs text-muted-foreground empty:hidden">
      {notice}
    </div>
  );

  if (desktop) {
    return (
      <>
        <div
          role="group"
          aria-label="Selection and actions"
          className="flex basis-full flex-wrap items-center gap-2"
        >
          {selecting ? (
            <>
              {status}
              {picks}
              {done}
            </>
          ) : (
            <>
              {quiet("Select", onStart, false, <CheckSquare className="mr-1.5 h-3.5 w-3.5" />)}
              {quiet("Select all", onAll, allDisabled)}
              {extra}
              {smart}
              {status}
            </>
          )}
          {/* Room for both buttons, or they take a line of their own; the settings' value gives way. */}
          <div
            className={cn(
              "flex flex-1 items-center justify-end gap-2",
              settingsButton ? "min-w-76" : "min-w-fit",
            )}
          >
            {settingsButton}
            {children}
          </div>
        </div>
        {noticeLine}
      </>
    );
  }

  return (
    <>
      {selecting ? (
        <>
          <div className="order-2 min-w-0 flex-1">{status}</div>
          <div className="order-2">{done}</div>
          <div
            role="group"
            aria-label="Selection"
            className="order-3 -mx-4 flex max-w-screen basis-full gap-2 overflow-x-auto px-4 [scrollbar-width:none] *:shrink-0"
          >
            {picks}
          </div>
        </>
      ) : (
        <div className="order-2 flex gap-2">
          {quiet("Select", onStart, false, <CheckSquare className="mr-1.5 h-3.5 w-3.5" />)}
          {status}
        </div>
      )}
      {noticeLine}
      {(settingsButton || children) && (
        <div
          ref={stripRef}
          role="group"
          aria-label="Actions"
          className="fixed inset-x-0 bottom-(--bottom-nav-h) z-30 flex animate-slide-up-fade items-center gap-2 border-t bg-[hsl(var(--sidebar))] px-safe-4 py-2"
        >
          {settingsButton}
          {children && <div className="flex min-w-0 flex-1 gap-2 *:flex-1">{children}</div>}
        </div>
      )}
    </>
  );
}
