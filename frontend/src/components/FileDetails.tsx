import { useMemo, useState, type ReactNode } from "react";
import { ChevronRight, Copy, Info, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useFileDetails } from "@/hooks/useFileDetails";
import { getErrorMessage } from "@/lib/api/client";
import { copyText } from "@/lib/copyText";
import { detailGroups, detailSummary, detailText, searchGroups } from "@/lib/fileDetails";
import { cn } from "@/lib/utils";
import type { CatalogueKind } from "@/types/catalogue";
import type { DetailGroup, FileDetails } from "@/types/fileDetails";

const OPEN_AT_FIRST = 2;

/** The (i) of a viewer's title bar, over the dark backdrop. */
export function FileDetailsButton({
  open,
  onToggle,
  className,
}: {
  open: boolean;
  onToggle: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label="File details"
      aria-expanded={open}
      onClick={onToggle}
      className={cn(
        "touch-target transition-colors hover:text-white focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
        open ? "text-white" : "text-white/70",
        className,
      )}
    >
      <Info className="h-5 w-5" aria-hidden />
    </button>
  );
}

function copy(text: string, said: string) {
  copyText(text)
    .then(() => toast.success(said))
    .catch(() => toast.error("Couldn't copy"));
}

function Group({
  group,
  open,
  onOpenChange,
}: {
  group: DetailGroup;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Collapsible open={open} onOpenChange={onOpenChange} className="border-t border-border/50">
      <CollapsibleTrigger className="flex w-full items-center gap-1.5 px-3 py-2 text-left text-xs font-medium transition-colors hover:bg-accent/50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:min-h-11">
        <ChevronRight
          aria-hidden
          className={cn("h-3.5 w-3.5 shrink-0 transition-transform", open && "rotate-90")}
        />
        {group.title}
      </CollapsibleTrigger>
      <CollapsibleContent className="overflow-hidden data-[state=closed]:animate-section-close data-[state=open]:animate-section-open">
        {group.error && <p className="px-3 pb-2 text-xs text-destructive">{group.error}</p>}
        <ul className="pb-2">
          {group.values.map(([name, value], i) => (
            <li key={`${name}-${i}`}>
              <button
                type="button"
                title="Copy this value"
                onClick={() => copy(value, `${name} copied`)}
                className="grid w-full grid-cols-[2fr_3fr] gap-3 px-3 py-1 text-left text-xs transition-colors hover:bg-accent/50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:min-h-11 pointer-coarse:items-center"
              >
                <span className="text-muted-foreground wrap-anywhere">{name}</span>
                <span className="wrap-anywhere">{value}</span>
              </button>
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}

function Details({ details }: { details: FileDetails }) {
  const [search, setSearch] = useState("");
  const [raw, setRaw] = useState(false);
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const groups = useMemo(() => detailGroups(details), [details]);
  const summary = useMemo(() => detailSummary(details), [details]);
  const shown = searchGroups(groups, search);
  const searching = search.trim() !== "";
  const rawText = raw ? JSON.stringify(details.tools, null, 2) : "";

  return (
    <>
      <div className="space-y-2 p-3">
        {summary.map((line) => (
          <p key={line} className="text-sm wrap-anywhere">
            {line}
          </p>
        ))}
        {!raw && (
          <div className="relative">
            <Search
              aria-hidden
              className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Escape" || !search) return;
                e.preventDefault(); // the viewer's Escape closes it
                setSearch("");
              }}
              placeholder="Search details"
              aria-label="Search details"
              className="h-8 pl-8"
            />
          </div>
        )}
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              copy(raw ? rawText : detailText(details.path, groups), "All details copied")
            }
          >
            <Copy className="h-3.5 w-3.5" />
            Copy all
          </Button>
          <Button variant="outline" size="sm" aria-pressed={raw} onClick={() => setRaw(!raw)}>
            {raw ? "Grouped" : "Raw"}
          </Button>
        </div>
      </div>
      {raw ? (
        <pre className="border-t border-border/50 p-3 font-mono text-2xs whitespace-pre-wrap wrap-anywhere">
          {rawText}
        </pre>
      ) : (
        shown.map((group) => (
          <Group
            key={group.title}
            group={group}
            open={
              searching ||
              (toggled[group.title] ??
                groups.findIndex((g) => g.title === group.title) < OPEN_AT_FIRST)
            }
            onOpenChange={(open) => setToggled((t) => ({ ...t, [group.title]: open }))}
          />
        ))
      )}
      {!raw && searching && shown.length === 0 && (
        <p className="border-t border-border/50 p-3 text-xs text-muted-foreground">
          Nothing matches "{search.trim()}".
        </p>
      )}
    </>
  );
}

function FileDetailsPanel({ kind, id }: { kind: CatalogueKind; id: number }) {
  const { data, isPending, error, refetch } = useFileDetails(kind, id);
  return (
    <section
      aria-label="File details"
      data-file-details
      className="absolute inset-0 animate-slide-up-fade overflow-y-auto overscroll-contain rounded-lg border border-border bg-card text-card-foreground"
    >
      {isPending && (
        <div className="space-y-2 p-3" role="status" aria-label="Reading the file">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-24 w-full" />
        </div>
      )}
      {error && (
        <div className="space-y-2 p-3">
          <p className="text-sm text-destructive">
            {getErrorMessage(error, "Couldn't read this file")}
          </p>
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
      )}
      {data && <Details key={`${kind}-${id}`} details={data} />}
    </section>
  );
}

/**
 * A viewer's picture (`children`) with everything the media tools can read from its file beside it,
 * or below it on an upright phone, while `file` is set.
 */
export function WithFileDetails({
  file,
  children,
  className,
}: {
  file: { kind: CatalogueKind; id: number } | null;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex min-h-0 flex-1 flex-col gap-3 md:flex-row max-md:landscape:flex-row",
        className,
      )}
    >
      {children}
      {file && (
        <div className="relative shrink-0 md:min-h-[60dvh] md:w-88 max-md:landscape:min-h-[60dvh] max-md:landscape:w-1/2 max-md:portrait:h-[45dvh]">
          <FileDetailsPanel kind={file.kind} id={file.id} />
        </div>
      )}
    </div>
  );
}
