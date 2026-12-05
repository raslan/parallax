import { Check, Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { formatDuration } from "@/lib/format";
import { languageName } from "@/lib/subtitle-langs";
import { LEFT_REASON_TEXT, sourceName } from "@/lib/subtitleRunDock";
import { MATCH_GRID, matchColumns } from "@/lib/matchGrid";
import { cn } from "@/lib/utils";
import { SeasonPackTag } from "@/components/subtitles/SeasonPackTag";
import { TapHint } from "@/components/TapHint";
import type { MatchRowState } from "@/types/subtitle";

/** The S01E03 label of a row, else the file name. */
function episodeLabel(r: Pick<MatchRowState, "season" | "episode" | "filename">): string {
  if (r.season != null && r.episode != null)
    return `S${String(r.season).padStart(2, "0")}E${String(r.episode).padStart(2, "0")}`;
  return r.filename;
}

/** What the length check said about a row's top candidate, as a short line. */
function LengthLine({ row, checksSkipped }: { row: MatchRowState; checksSkipped: boolean }) {
  const l = row.lengthResult;
  if (!l)
    return (
      <span className="text-muted-foreground">
        {checksSkipped ? "length not checked" : "checking length…"}
      </span>
    );
  if ("error" in l) return <span className="text-muted-foreground">length not checked</span>;
  if (l.length === "short" || l.length === "long")
    return (
      <span className="text-amber-500">
        Check: ends at {formatDuration(l.last)}
        {l.videoDuration ? `, video is ${formatDuration(l.videoDuration)}` : ""}
      </span>
    );
  if (l.length === "ok")
    return (
      <span className="text-muted-foreground">
        length ✓ {formatDuration(l.last)}
        {l.videoDuration ? ` of ${formatDuration(l.videoDuration)}` : ""}
      </span>
    );
  return <span className="text-muted-foreground">length unknown</span>;
}

/** One cell: a video in one wanted language. */
function MatchCell({
  row,
  keepExisting,
  checksSkipped,
  onToggleUse,
  onFindAnother,
  onCompare,
}: {
  row: MatchRowState;
  keepExisting: boolean;
  checksSkipped: boolean;
  onToggleUse: (key: string) => void;
  onFindAnother: (key: string) => void;
  onCompare: (row: MatchRowState) => void;
}) {
  const label = `${episodeLabel(row)} ${languageName(row.language)}`;
  if (row.status === "checking")
    return (
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Loader2 className="h-3 w-3 animate-spin" />
        Searching…
      </span>
    );
  if (row.status === "has_real")
    return (
      <div className="space-y-0.5 text-xs">
        <p>Has a real subtitle</p>
        <button
          type="button"
          onClick={() => onFindAnother(row.key)}
          aria-label={`Find another for ${label}`}
          className="flex items-center gap-1 text-muted-foreground underline-offset-2 hover:text-foreground hover:underline pointer-coarse:min-h-11"
        >
          <Search className="h-3 w-3" />
          Find another…
        </button>
      </div>
    );
  if (row.status === "failed")
    return (
      <div className="space-y-0.5 text-xs">
        <p className="text-amber-500">Search failed</p>
        {row.errors.map((e) => (
          <p key={`${e.provider}:${e.message}`} className="text-3xs text-muted-foreground">
            {e.provider === "search" ? e.message : `${sourceName(e.provider)}: ${e.message}`}
          </p>
        ))}
        <button
          type="button"
          onClick={() => onFindAnother(row.key)}
          aria-label={`Find another for ${label}`}
          className="flex items-center gap-1 text-muted-foreground underline-offset-2 hover:text-foreground hover:underline pointer-coarse:min-h-11"
        >
          <Search className="h-3 w-3" />
          Find another…
        </button>
      </div>
    );
  if (row.status === "none" || !row.candidate)
    return (
      <div className="space-y-0.5 text-xs">
        <p className="text-muted-foreground">None found</p>
        {row.errors.map((e) => (
          <p key={`${e.provider}:${e.message}`} className="text-3xs text-muted-foreground">
            {sourceName(e.provider)}: {e.message}
          </p>
        ))}
      </div>
    );
  const c = row.candidate;
  const using = row.verdict === "use" || row.verdict === "use_and_sync";
  const saved = row.outcome === "saved";
  return (
    <div className="flex items-start gap-2 text-xs">
      {saved ? (
        <span className="mt-0.5 flex shrink-0 items-center gap-1 text-primary">
          <Check className="h-3.5 w-3.5" />
          <span>Saved</span>
        </span>
      ) : (
        <Checkbox
          checked={using}
          onCheckedChange={() => onToggleUse(row.key)}
          aria-label={`Download ${label}`}
          className="mt-0.5 shrink-0"
        />
      )}
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="flex min-w-0 items-center gap-1.5 max-md:flex-wrap">
          <span className="shrink-0 rounded-sm border border-border px-1 text-3xs font-medium">
            {sourceName(c.provider)}
          </span>
          <SeasonPackTag candidate={c} tappable />
          <TapHint content={c.release}>
            <span
              className="min-w-0 font-mono text-2xs wrap-anywhere max-md:basis-full md:truncate"
              title={c.release}
            >
              {c.release}
            </span>
          </TapHint>
        </p>
        <p className="text-3xs">
          <LengthLine row={row} checksSkipped={checksSkipped} />
          {row.verdict === "use_and_sync" && (
            <span className="text-muted-foreground"> · then sync</span>
          )}
        </p>
        {row.outcome === "left" && row.reason && (
          <p className="text-3xs text-amber-500">Left for you: {LEFT_REASON_TEXT[row.reason]}</p>
        )}
        {row.outcome === "failed" && (
          <p className="text-3xs text-destructive">Save failed: {row.detail ?? "Unknown error"}</p>
        )}
        {saved && row.detail && <p className="text-3xs text-amber-500">{row.detail}</p>}
        {row.hasReal && !keepExisting && !saved && (
          <p className="text-3xs text-amber-500">Replaces the existing subtitle</p>
        )}
        {row.machineKind && !keepExisting && (
          <p className="text-3xs text-amber-500">
            Replaces the {row.machineKind} {languageName(row.language)} file
          </p>
        )}
      </div>
      <Button
        size="sm"
        variant="ghost"
        className="h-6 shrink-0 px-1.5 text-3xs pointer-coarse:h-11 pointer-coarse:px-3"
        aria-label={`Compare candidates for ${label}`}
        onClick={() => onCompare(row)}
      >
        Compare
      </Button>
    </div>
  );
}

/**
 * One video of the matches: its episode label, then a cell per wanted language with the chosen
 * candidate (source, release, length check, a tickbox to download it, Compare), "Has a
 * real subtitle" with Find another, or "None found" with each source's reason. When Keep
 * existing is off and a generated or translated file of that language exists, the cell
 * says the download replaces it. Props-in/callbacks-out.
 */
export function MatchRow({
  cells,
  wanted,
  keepExisting,
  checksSkipped,
  onToggleUse,
  onFindAnother,
  onCompare,
}: {
  /** The row's cells in `wanted` order (a missing language has none). */
  cells: (MatchRowState | undefined)[];
  wanted: string[];
  keepExisting: boolean;
  checksSkipped: boolean;
  onToggleUse: (key: string) => void;
  onFindAnother: (key: string) => void;
  onCompare: (row: MatchRowState) => void;
}) {
  const first = cells.find((c) => c);
  if (!first) return null;
  return (
    <div
      className={cn(MATCH_GRID, "items-start gap-3 border-t border-border/60 px-3 py-2")}
      style={matchColumns(wanted.length)}
    >
      <TapHint content={first.filename}>
        <span
          className="font-mono text-xs wrap-anywhere @max-2xl/matches:font-semibold @2xl/matches:truncate"
          title={first.filename}
        >
          {episodeLabel(first)}
        </span>
      </TapHint>
      {wanted.map((language, i) => {
        const row = cells[i];
        return (
          <div key={language} className="min-w-0">
            <p className="text-3xs font-medium uppercase tracking-widest text-muted-foreground @2xl/matches:hidden">
              {languageName(language)}
            </p>
            {row ? (
              <MatchCell
                row={row}
                keepExisting={keepExisting}
                checksSkipped={checksSkipped}
                onToggleUse={onToggleUse}
                onFindAnother={onFindAnother}
                onCompare={onCompare}
              />
            ) : (
              <span className="text-xs text-muted-foreground">—</span>
            )}
          </div>
        );
      })}
    </div>
  );
}
