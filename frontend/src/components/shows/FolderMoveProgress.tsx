import { Card } from "@/components/ui/card";
import { ProgressBar } from "@/components/ProgressBar";
import { SyncErrors } from "@/components/shows/SyncErrors";
import type { ShowFolderMove } from "@/types/shows";

const PHASES: Record<ShowFolderMove["phase"], string> = {
  moving: "Moving the show",
  copying: "Copying the show and checking each copy",
  finishing: "Finishing the move",
};

/** A running move of the show's folder, or what the user must know about the last one. */
export function FolderMoveProgress({ move }: { move: ShowFolderMove | null | undefined }) {
  if (!move) return null;
  if (move.active) {
    const pct = move.size > 0 ? (move.size_done / move.size) * 100 : null;
    return (
      <Card className="animate-fade-in space-y-2 bg-px-surface p-3">
        <p aria-live="polite" className="text-sm font-medium">
          {PHASES[move.phase]}
        </p>
        <ProgressBar value={move.phase === "copying" ? pct : null} label="Move progress" />
        <p className="text-xs text-muted-foreground tabular-nums">
          {move.phase === "copying" && `${move.files_done} of ${move.files} files. `}
          To <span className="break-all font-mono">{move.new}</span>
        </p>
      </Card>
    );
  }
  if (move.error) {
    return (
      <Card className="border-destructive/50 bg-px-surface p-3">
        <SyncErrors errors={[move.error]} />
      </Card>
    );
  }
  if (move.left_files === 0) return null;
  return (
    <Card role="status" className="space-y-2 bg-px-surface p-3 text-sm wrap-anywhere">
      <p>
        The show moved, but {move.left_files === 1 ? "1 file" : `${move.left_files} files`} stayed
        in the old folder, <span className="font-mono">{move.old}</span>, because they changed
        during the move or could not be removed.
      </p>
      <ul
        aria-label="Files left behind"
        className="max-h-32 overflow-y-auto font-mono text-xs text-muted-foreground"
      >
        {move.left.map((n) => (
          <li key={n}>{n}</li>
        ))}
        {move.left_files > move.left.length && (
          <li className="font-sans">and {move.left_files - move.left.length} more</li>
        )}
      </ul>
    </Card>
  );
}
