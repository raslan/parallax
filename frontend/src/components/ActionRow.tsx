import { useEffect, type ReactNode } from "react";
import { Check, CheckSquare, ListChecks, SlidersVertical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useElementHeight } from "@/hooks/useElementHeight";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { formatSize } from "@/lib/format";
import { cn } from "@/lib/utils";

const TOUCH = "pointer-coarse:h-11";

// A greyed-out action is a plain grey button: dimmed accent colours are hard to read.
const ACTIONS =
  "[&>button]:disabled:border [&>button]:disabled:border-border [&>button]:disabled:bg-muted [&>button]:disabled:text-muted-foreground [&>button]:disabled:opacity-100";

type Props = {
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
  /** The page's action button or buttons. The label says how many files it acts on. */
  children?: ReactNode;
};

/** The ways of picking files, in the look of the row they sit in. */
function Picks({
  onAll,
  onNone,
  onInvert,
  onSmart,
  allDisabled = false,
  count,
  extra,
  quiet = false,
}: Pick<Props, "onAll" | "onNone" | "onInvert" | "onSmart" | "allDisabled" | "count" | "extra"> & {
  quiet?: boolean;
}) {
  const pick = (label: string, onClick: () => void, disabled = false, icon?: ReactNode) => (
    <Button
      type="button"
      variant={quiet ? "ghost" : "outline"}
      size="sm"
      onClick={onClick}
      disabled={disabled}
      className={cn(TOUCH, quiet && "px-2 text-muted-foreground")}
    >
      {!quiet && icon}
      {label}
    </Button>
  );
  return (
    <>
      {pick("All", onAll, allDisabled)}
      {pick("None", onNone, count === 0)}
      {onInvert && pick("Invert", onInvert)}
      {extra}
      {onSmart && pick("Smart select", onSmart, false, <ListChecks className="h-3.5 w-3.5" />)}
    </>
  );
}

function ModeButton({
  selecting,
  onStart,
  onStop,
}: Pick<Props, "selecting" | "onStart" | "onStop">) {
  const Icon = selecting ? Check : CheckSquare;
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={selecting ? onStop : onStart}
      className={cn(TOUCH, "w-22 shrink-0")}
    >
      <Icon className="h-3.5 w-3.5" />
      {selecting ? "Done" : "Select"}
    </Button>
  );
}

function SettingsButton({ settings }: Pick<Props, "settings">) {
  if (!settings || settings.hidden) return null;
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-haspopup="dialog"
      title={settings.value}
      onClick={settings.onOpen}
      aria-label={`${settings.label} ${settings.value}`}
      className={cn(
        TOUCH,
        "min-w-24 shrink-[1000] justify-start gap-1.5 max-md:flex-1 tight:min-w-9 tight:px-2.5 tight:[&>span]:hidden",
      )}
    >
      <SlidersVertical className="h-3.5 w-3.5 shrink-0" />
      <span className="shrink-0">{settings.label}</span>
      <span className="min-w-0 truncate font-normal text-muted-foreground">{settings.value}</span>
    </Button>
  );
}

function Notice({ notice }: Pick<Props, "notice">) {
  if (!notice) return null;
  return (
    <div className="order-4 basis-full space-y-2 text-xs text-muted-foreground empty:hidden">
      {notice}
    </div>
  );
}

const picked = ({ count, bytes }: Pick<Props, "count" | "bytes">) =>
  `${count.toLocaleString()} selected${bytes ? ` · ${formatSize(bytes)}` : ""}`;

function DesktopRow(props: Props) {
  const { count, bytes, summary, selecting, settings, children } = props;
  return (
    <>
      <div
        role="group"
        aria-label="Selection and actions"
        data-selecting={selecting || undefined}
        className="flex min-w-0 flex-1 items-center gap-2"
      >
        <ModeButton {...props} />
        {selecting && (
          // Where even the smallest row has no room for them all, they scroll sideways.
          <div
            role="group"
            aria-label="Selection"
            className="flex min-w-0 animate-fade-in items-center overflow-x-auto [scrollbar-width:none] *:shrink-0"
          >
            <Picks {...props} quiet />
          </div>
        )}
        <div role="status" className="ml-auto shrink-0 text-sm tabular-nums">
          {selecting && <span className="sr-only">{picked(props)}</span>}
          {/* The open settings drawer says it too. */}
          {count > 0 && !settings?.hidden && summary && (
            <span className="hidden animate-fade-in items-center gap-1.5 @min-[70rem]/row:flex">
              {bytes ? formatSize(bytes) : null} {summary}
            </span>
          )}
        </div>
        <SettingsButton settings={settings} />
        {children && <div className={cn("flex shrink-0 gap-2", ACTIONS)}>{children}</div>}
      </div>
      <Notice {...props} />
    </>
  );
}

/** Publishes the strip's height as `--selection-bar-room`, so the last files scroll clear of it. */
function PhoneRow(props: Props) {
  const { count, summary, selecting, settings, children } = props;
  const [stripHeight, stripRef] = useElementHeight();
  useEffect(() => {
    if (stripHeight === 0) return;
    const { style } = document.documentElement;
    style.setProperty("--selection-bar-room", `${stripHeight}px`);
    return () => {
      style.removeProperty("--selection-bar-room");
    };
  }, [stripHeight]);

  return (
    <>
      <div className={cn("order-2 flex items-center gap-2", selecting && "min-w-0 flex-1")}>
        <div role="status" className="min-w-0 flex-1 text-sm tabular-nums empty:hidden">
          {selecting && (
            <span className="flex animate-fade-in flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="font-medium">{picked(props)}</span>
              {count > 0 && summary}
            </span>
          )}
        </div>
        <ModeButton {...props} />
      </div>
      {selecting && (
        <div
          role="group"
          aria-label="Selection"
          className="order-3 -mx-4 flex max-w-screen basis-full gap-2 overflow-x-auto px-4 [scrollbar-width:none] *:shrink-0"
        >
          <Picks {...props} />
        </div>
      )}
      <Notice {...props} />
      {((settings && !settings.hidden) || children) && (
        <div
          ref={stripRef}
          role="group"
          aria-label="Actions"
          className="fixed inset-x-0 bottom-(--bottom-nav-h) z-30 flex animate-slide-up-fade items-center gap-2 border-t bg-[hsl(var(--sidebar))] px-safe-4 py-2"
        >
          <SettingsButton settings={settings} />
          {children && (
            <div className={cn("flex min-w-0 flex-1 gap-2 *:flex-1", ACTIONS)}>{children}</div>
          )}
        </div>
      )}
    </>
  );
}

/**
 * A page's selection and its action, on the filters' row (`LibraryBrowse`) and always in view:
 * picking files at the left, acting on them at the right. On a phone the settings and the action
 * sit in a strip above the bottom bar instead.
 */
export function ActionRow(props: Props) {
  return useIsDesktop() ? <DesktopRow {...props} /> : <PhoneRow {...props} />;
}
