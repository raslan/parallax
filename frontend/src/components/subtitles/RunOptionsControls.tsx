import { Checkbox } from "@/components/ui/checkbox";
import type { RunOptions, SyncEngine } from "@/lib/subtitleRunDock";
import { ChoiceGroup } from "@/components/ChoiceGroup";

const ENGINES: SyncEngine[] = ["alass", "ffsubsync"];

/**
 * The two run tickboxes and the sync engine: Keep existing subtitles, Sync after download
 * (alass | ffsubsync). Used by the download dock of the Matches view and, when the sure
 * matches are saved automatically, by the Titles step. The choices are page state, off on
 * every start and never remembered. Props-in/callbacks-out.
 */
export function RunOptionsControls({
  options,
  onChange,
}: {
  options: RunOptions;
  onChange: (change: Partial<RunOptions>) => void;
}) {
  return (
    <>
      <label className="flex items-center gap-1.5 text-xs pointer-coarse:min-h-9">
        <Checkbox
          checked={options.keepExisting}
          onCheckedChange={(v) => onChange({ keepExisting: v === true })}
          aria-label="Keep existing subtitles"
        />
        Keep existing subtitles
      </label>
      <span className="flex items-center gap-1.5 text-xs">
        <label className="flex items-center gap-1.5 pointer-coarse:min-h-9">
          <Checkbox
            checked={options.syncAfter}
            onCheckedChange={(v) => onChange({ syncAfter: v === true })}
            aria-label="Sync after download"
          />
          Sync after download
        </label>
        <ChoiceGroup
          label="Sync engine"
          value={options.engine}
          onChange={(engine) => onChange({ engine })}
          itemClassName="min-h-6 px-2 font-mono text-3xs"
          options={ENGINES.map((e) => ({ value: e, label: e }))}
        />
      </span>
    </>
  );
}
