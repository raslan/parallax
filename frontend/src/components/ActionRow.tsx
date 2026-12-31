import { useEffect, type ComponentProps, type ReactNode } from "react";
import {
  CheckCheck,
  CheckSquare,
  CircleMinus,
  Contrast,
  ListChecks,
  Sparkles,
  SquareDashed,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import { Tip } from "@/components/Tip";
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
  /** Shows the selection row. Where `onStart` can start it, its room is kept while it is hidden. */
  selecting: boolean;
  /** Left out where picking has no mode to start or leave: then there is no Select button. */
  onStart?: () => void;
  onStop?: () => void;
  onAll?: () => void;
  onNone?: () => void;
  /** Back to what the page picks by itself. */
  onSuggested?: () => void;
  suggestedDisabled?: boolean;
  onInvert?: () => void;
  allDisabled?: boolean;
  onSmart?: () => void;
  /** A page's own way of selecting. */
  extra?: ReactNode;
  /** Picked files the action makes no sense for, and unselecting them: "Skip 50 HEVC". */
  skip?: { count: number; what: string; why: string; onSkip: () => void } | null;
  /** What to say at the right of the selection row, instead of the count and the size. */
  status?: ReactNode;
  /** What else is true of the picks, in a few words beside the count. */
  also?: ReactNode;
  /** On a phone, the strip with the action shows only while selecting. */
  stripWhileSelecting?: boolean;
  /** Anything not about the picks, on lines of its own under the row: those move the files. */
  notice?: ReactNode;
  /** The action's options, said in short; the button opens their drawer. */
  options?: { value: string; onOpen: () => void; hidden: boolean };
  /** The page's action button or buttons. The label says how many files it acts on. */
  children?: ReactNode;
};

function PickButton({
  icon: Icon,
  label,
  className,
  ...props
}: ComponentProps<typeof Button> & { icon: LucideIcon; label: string }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className={cn(
        TOUCH,
        "gap-1 px-1.5 max-md:px-1 underline decoration-foreground/40 underline-offset-4 hover:decoration-current disabled:no-underline",
        className,
      )}
      {...props}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {label}
    </Button>
  );
}

/** The ways of picking files. */
function Picks({
  onSuggested,
  suggestedDisabled = false,
  onAll,
  onNone,
  onInvert,
  onSmart,
  allDisabled = false,
  count,
  extra,
}: Props) {
  return (
    <>
      {onSuggested && (
        <PickButton
          icon={Sparkles}
          label="Suggested"
          onClick={onSuggested}
          disabled={suggestedDisabled}
        />
      )}
      {onAll && <PickButton icon={CheckCheck} label="All" onClick={onAll} disabled={allDisabled} />}
      {onNone && (
        <PickButton icon={SquareDashed} label="None" onClick={onNone} disabled={count === 0} />
      )}
      {onInvert && <PickButton icon={Contrast} label="Invert" onClick={onInvert} />}
      {extra}
      {onSmart && (
        <PickButton icon={ListChecks} label="Smart" aria-label="Smart select" onClick={onSmart} />
      )}
    </>
  );
}

function SkipPick({ skip, className }: Pick<Props, "skip"> & { className?: string }) {
  if (!skip) return null;
  return (
    <Tip label={skip.why} side="bottom">
      <PickButton
        icon={CircleMinus}
        label={`Skip ${skip.count.toLocaleString()} ${skip.what}`}
        onClick={skip.onSkip}
        className={cn(
          "animate-fade-in text-primary decoration-primary/40 hover:text-primary",
          className,
        )}
      />
    </Tip>
  );
}

function ModeButton({
  selecting,
  onStart,
  onStop,
}: Pick<Props, "selecting" | "onStart" | "onStop">) {
  if (!onStart) return null;
  const Icon = selecting ? X : CheckSquare;
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={selecting ? onStop : onStart}
      className={cn(TOUCH, "w-22 shrink-0")}
    >
      <Icon className="h-3.5 w-3.5" />
      {selecting ? "Cancel" : "Select"}
    </Button>
  );
}

function OptionsButton({ options }: Pick<Props, "options">) {
  if (!options || options.hidden) return null;
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-haspopup="dialog"
      title={options.value}
      onClick={options.onOpen}
      aria-label={`Options ${options.value}`}
      className={cn(
        TOUCH,
        // Tinted like the action it belongs to; finding files is outlined.
        "border-[var(--px-accent-border)] bg-primary/10 hover:bg-primary/20",
        "min-w-24 justify-start gap-1.5 max-md:flex-1 tight:min-w-9 tight:px-2.5 tight:[&>span]:hidden",
      )}
    >
      <Wrench className="h-3.5 w-3.5 shrink-0 text-primary" />
      <span className="shrink-0">Options</span>
      <span className="min-w-0 truncate font-normal text-muted-foreground">{options.value}</span>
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
  `${count.toLocaleString()} selected${bytes ? ` · ${formatSize(bytes).replace(" ", "\u00a0")}` : ""}`;

const hasSelectionRow = ({ selecting, onStart }: Props) => selecting || !!onStart;

/** Hidden, not left out, so the files below never move when selecting starts or ends. */
const selectionRow = (selecting: boolean, className: string) => ({
  role: "group",
  "aria-label": "Selection",
  style: selecting ? undefined : ({ visibility: "hidden" } as const),
  className: cn("order-3 basis-full text-xs", selecting && "animate-fade-in", className),
});

/** Under the row while selecting: the ways of picking at the left, what is picked at the right. */
function SelectionRow(props: Props) {
  const { count, summary, options, skip, status, also, selecting } = props;
  // In little room the estimate wraps, so the second line is there before anything is picked.
  const twoLines = summary && !options?.hidden && "@max-[44rem]/row:min-h-17";
  return (
    <div
      {...selectionRow(
        selecting,
        cn("flex flex-wrap content-start items-center gap-x-4 gap-y-1", twoLines),
      )}
    >
      <div className="-ml-1.5 flex items-center">
        <Picks {...props} />
        <SkipPick skip={skip} />
      </div>
      <div role="status" className="ml-auto flex min-h-8 items-center gap-2 tabular-nums">
        <span className="font-medium">{status ?? picked(props)}</span>
        {count > 0 && also}
        {count > 0 && summary && (
          // The open options drawer says it too, so there it may give way.
          <span className={cn(options?.hidden && "hidden @min-[52rem]/row:inline")}>{summary}</span>
        )}
      </div>
    </div>
  );
}

function DesktopRow(props: Props) {
  const { options, children } = props;
  return (
    <>
      <div
        role="group"
        aria-label="Selection and actions"
        data-actions
        className="flex min-w-0 flex-1 items-center gap-2"
      >
        <ModeButton {...props} />
        <div className="ml-auto flex min-w-0 items-center gap-2">
          <OptionsButton options={options} />
          {children && <div className={cn("flex shrink-0 gap-2", ACTIONS)}>{children}</div>}
        </div>
      </div>
      {hasSelectionRow(props) && <SelectionRow {...props} />}
      <Notice {...props} />
    </>
  );
}

/** The phone's version of `SelectionRow`: the estimate and `skip` go on the line below. */
function PhoneSelection(props: Props) {
  const { count, summary, skip, status, also, selecting } = props;
  return (
    <div {...selectionRow(selecting, "")}>
      <div className="flex items-center justify-between gap-2">
        <div className="-ml-1 flex shrink-0 items-center">
          <Picks {...props} />
        </div>
        {/* Two lines of it are no taller than the buttons, so a long count moves nothing. */}
        <div role="status" className="min-w-0 text-right leading-4 font-medium tabular-nums">
          {status ?? picked(props)}
        </div>
      </div>
      {/* Reversed: the estimate stays under its count, with or without `skip`. */}
      {summary && (
        <div className="flex min-h-6 flex-row-reverse flex-wrap items-center gap-x-3">
          {count > 0 && summary}
          {count > 0 && also && <div className="mr-auto">{also}</div>}
          {skip && (
            <div className="-ml-1 mr-auto">
              <SkipPick skip={skip} className="touch-target h-6 pointer-coarse:h-6" />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Publishes the strip's height as `--selection-bar-room`, so the last files scroll clear of it. */
function PhoneRow(props: Props) {
  const { selecting, options, children, stripWhileSelecting = false } = props;
  const hasStrip = (options && !options.hidden) || children;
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
      <div className="order-2 -mr-3 ml-auto">
        <ModeButton {...props} />
      </div>
      {hasSelectionRow(props) && <PhoneSelection {...props} />}
      <Notice {...props} />
      {hasStrip && (selecting || !stripWhileSelecting) && (
        <div
          ref={stripRef}
          role="group"
          aria-label="Actions"
          className="fixed inset-x-0 bottom-(--bottom-nav-h) z-30 flex animate-slide-up-fade items-center gap-2 border-t bg-[hsl(var(--sidebar))] px-safe-4 py-2"
        >
          <OptionsButton options={options} />
          {children && (
            <div className={cn("flex min-w-fit flex-1 gap-2 *:flex-1", ACTIONS)}>{children}</div>
          )}
        </div>
      )}
    </>
  );
}

/**
 * A page's selection and its action, on the filters' row (`LibraryBrowse`) and always in view. The
 * ways of picking files get a row of their own, seen only while selecting. On a phone the options and
 * the action sit in a strip above the bottom bar instead.
 */
export function ActionRow(props: Props) {
  return useIsDesktop() ? <DesktopRow {...props} /> : <PhoneRow {...props} />;
}
