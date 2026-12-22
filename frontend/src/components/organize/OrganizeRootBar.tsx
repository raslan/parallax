import { CheckCircle2, FolderOpen, RefreshCw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ProgressBar } from "@/components/ProgressBar";
import { SectionHeader } from "@/components/SectionHeader";
import { TapHint } from "@/components/TapHint";
import { Tip } from "@/components/Tip";
import { Checkbox } from "@/components/ui/checkbox";
import { REDACTED_FOLDER } from "@/lib/organizeRedact";
import { cn } from "@/lib/utils";
import type { ScanState } from "@/types/organize";

function RedactToggle({
  redact,
  onRedact,
}: {
  redact: boolean;
  onRedact: ((v: boolean) => void) | undefined;
}) {
  if (!onRedact) return null;
  return (
    <Tip label="Hide every folder and file name and thumbnail, handy for demos">
      <label className="flex cursor-pointer items-center gap-2 pr-1 text-xs text-muted-foreground transition-colors hover:text-foreground max-sm:basis-full pointer-coarse:min-h-11">
        <Checkbox checked={redact} onCheckedChange={(v) => onRedact(v === true)} />
        Redact names
      </label>
    </Tip>
  );
}

export function OrganizeRootBar({
  root,
  scan,
  busy,
  onChangeFolder,
  onRescan,
  redact = false,
  onRedact,
  label = "Organizing",
  changeHint = "Pick a different folder to organize",
}: {
  root: string;
  redact?: boolean;
  /** Omit for a page with no Redact names tickbox. */
  onRedact?: (v: boolean) => void;
  label?: string;
  changeHint?: string;
  scan: ScanState | undefined;
  busy: boolean;
  onChangeFolder: () => void;
  onRescan: () => void;
}) {
  const running = busy || scan?.status === "running";
  const failed = !running && scan?.status === "error";
  const folders = scan?.folders_scanned ?? 0;
  const shownRoot = redact ? REDACTED_FOLDER : root;

  return (
    <div className="relative overflow-hidden rounded-md border bg-px-surface">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
        <div
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-md border transition-colors duration-100",
            running ? "border-primary/50 text-primary" : "text-muted-foreground",
          )}
          style={running ? { background: "var(--px-accent-dim)" } : undefined}
        >
          <FolderOpen className={cn("h-4 w-4", running && "animate-pulse")} />
        </div>

        <div className="min-w-0 flex-1 basis-64">
          <SectionHeader>{label}</SectionHeader>
          <TapHint content={shownRoot} tooltip>
            <p className="truncate font-mono text-sm">{shownRoot}</p>
          </TapHint>
        </div>

        <div
          className="flex min-w-32 items-center gap-2 text-xs text-muted-foreground"
          aria-live="polite"
        >
          {running ? (
            <span key="running" className="animate-fade-in tabular-nums">
              Scanning
              <span key={folders} className="mx-1 inline-block animate-pop text-foreground">
                {folders.toLocaleString()}
              </span>
              folders
            </span>
          ) : failed ? (
            <span
              key="failed"
              className="flex animate-fade-in items-center gap-1.5 text-destructive"
            >
              <TriangleAlert className="h-3.5 w-3.5" />
              Scan failed
            </span>
          ) : scan?.status === "done" ? (
            <span key="done" className="flex animate-fade-in items-center gap-1.5 tabular-nums">
              <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
              {folders.toLocaleString()} folders indexed
            </span>
          ) : null}
        </div>

        {/* Below `sm`: the tickbox on a line of its own, the two buttons sharing the next. */}
        <div className="flex items-center gap-2 max-sm:basis-full max-sm:flex-wrap">
          <RedactToggle redact={redact} onRedact={onRedact} />
          <Tip label="Re-read the folder from disk">
            <Button
              size="sm"
              variant="outline"
              className="max-sm:flex-1 pointer-coarse:h-11"
              disabled={running}
              onClick={onRescan}
            >
              <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", running && "animate-spin")} />
              Rescan
            </Button>
          </Tip>
          <Tip label={changeHint}>
            <Button
              size="sm"
              variant="outline"
              className="max-sm:flex-1 pointer-coarse:h-11"
              onClick={onChangeFolder}
            >
              <FolderOpen className="mr-1.5 h-3.5 w-3.5" />
              Change folder
            </Button>
          </Tip>
        </div>
      </div>

      {/* Scan progress hugs the bottom edge and fades out when finished. */}
      <div
        className={cn(
          "absolute inset-x-0 bottom-0 transition-opacity duration-200",
          running ? "opacity-100" : "opacity-0",
        )}
        aria-hidden={!running}
      >
        <ProgressBar value={null} label="Scanning folder" className="h-0.5 rounded-none" />
      </div>
    </div>
  );
}
