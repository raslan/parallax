import { SelectionBar } from "@/components/SelectionBar";
import { Button } from "@/components/ui/button";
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
  onClear,
  onForget,
  onDelete,
  onRedownload,
  busy = false,
}: {
  busy?: boolean;
  picked: ShowEpisode[];
  forgettable: ShowEpisode[];
  deletable: ShowEpisode[];
  fetchable: ShowEpisode[];
  onClear: () => void;
  onForget: Run;
  onDelete: Run;
  onRedownload: Run;
}) {
  const groups = [
    { label: "Forget", rows: forgettable, run: onForget, destructive: false },
    { label: "Delete", rows: deletable, run: onDelete, destructive: true },
    { label: "Download again", rows: fetchable, run: onRedownload, destructive: false },
  ];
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
            onClick={() =>
              void g.run(g.rows).then((ok) => {
                if (ok) onClear();
              })
            }
          >
            {g.label} {g.rows.length} of {picked.length}
          </Button>
        ))}
    </SelectionBar>
  );
}
