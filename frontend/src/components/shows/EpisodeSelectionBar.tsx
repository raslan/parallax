import { SelectionBar } from "@/components/SelectionBar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { ShowEpisode } from "@/types/shows";

type Run = (rows: ShowEpisode[]) => Promise<boolean>;

/**
 * The bulk bar for picked episodes. Each action counts the picked rows it fits, and a
 * successful one clears the pick.
 */
export function EpisodeSelectionBar({
  picked,
  forgettable,
  deletable,
  fetchable,
  movable,
  seasons,
  onClear,
  onForget,
  onDelete,
  onRedownload,
  onMove,
  busy = false,
}: {
  busy?: boolean;
  picked: ShowEpisode[];
  forgettable: ShowEpisode[];
  deletable: ShowEpisode[];
  fetchable: ShowEpisode[];
  movable: ShowEpisode[];
  /** Every season of the show. */
  seasons: number[];
  onClear: () => void;
  onForget: Run;
  onDelete: Run;
  onRedownload: Run;
  /** `target` null is a new season. */
  onMove: (rows: ShowEpisode[], target: number | null) => Promise<boolean>;
}) {
  const groups = [
    { label: "Forget", rows: forgettable, run: onForget, destructive: false },
    { label: "Delete", rows: deletable, run: onDelete, destructive: true },
    { label: "Download again", rows: fetchable, run: onRedownload, destructive: false },
  ];
  const clearOnDone = (done: Promise<boolean>) =>
    void done.then((ok) => {
      if (ok) onClear();
    });
  const into = seasons.filter((s) => !movable.some((e) => e.season === s));
  return (
    <SelectionBar count={picked.length} onClear={onClear}>
      {groups
        .filter((g) => g.rows.length > 0)
        .map((g) => (
          <Button
            key={g.label}
            size="sm"
            disabled={busy}
            variant={g.destructive ? "destructive" : "outline"}
            onClick={() => clearOnDone(g.run(g.rows))}
          >
            {g.label} {g.rows.length} of {picked.length}
          </Button>
        ))}
      {movable.length > 0 && (
        <>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => clearOnDone(onMove(movable, null))}
          >
            Move to new season {movable.length} of {picked.length}
          </Button>
          {into.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="outline" disabled={busy}>
                  Move to season…
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="max-h-72 overflow-y-auto">
                {into.map((s) => (
                  <DropdownMenuItem
                    key={s}
                    className="pointer-coarse:min-h-11"
                    onSelect={() => clearOnDone(onMove(movable, s))}
                  >
                    Season {s}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </>
      )}
    </SelectionBar>
  );
}
