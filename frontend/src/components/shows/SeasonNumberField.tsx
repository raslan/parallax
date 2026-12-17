import { Loader2 } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { canMoveExisting, numberLocked, renumberTo, type SourceDraft } from "@/lib/editSource";
import { renumberLines } from "@/lib/showMove";
import type { ShowSource, SourceRenumberPreview } from "@/types/shows";

interface RenumberState {
  renumber: SourceRenumberPreview | undefined;
  renumberLoading: boolean;
  renumberFailed: boolean;
}

function RenumberLines({ p, season }: { p: RenumberState; season: number }) {
  if (p.renumberLoading) {
    return (
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        Counting the videos in Season {season}…
      </p>
    );
  }
  if (p.renumberFailed) {
    return (
      <p role="alert" className="text-xs text-destructive">
        The season could not be checked, so it cannot be renumbered now. Try again, or untick the
        option.
      </p>
    );
  }
  if (!p.renumber) return null;
  if (p.renumber.refusal) {
    return (
      <p role="alert" className="text-xs text-destructive">
        {p.renumber.refusal}
      </p>
    );
  }
  return (
    <div className="space-y-1 text-xs text-muted-foreground">
      {renumberLines(p.renumber).map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  );
}

function MoveOption({
  source,
  draft,
  onDraft,
  state,
}: {
  source: ShowSource;
  draft: SourceDraft;
  onDraft: (draft: SourceDraft) => void;
  state: RenumberState;
}) {
  return (
    <div className="space-y-1">
      <label className="flex items-center gap-2 text-sm pointer-coarse:min-h-11">
        <Checkbox
          checked={draft.moveExisting}
          onCheckedChange={(on) =>
            onDraft({
              ...draft,
              moveExisting: on === true,
              seasonNumber: on === true ? draft.seasonNumber : String(source.season_number),
            })
          }
          className="touch-target"
        />
        Also move the videos already in this season
      </label>
      <p className="text-xs text-muted-foreground">
        Renumbers the whole season: its folder and every video&apos;s file name, tag and NFO.
        Episode numbers stay. Held videos keep their files.
      </p>
      {renumberTo(source, draft) !== null && (
        <RenumberLines p={state} season={source.season_number} />
      )}
    </div>
  );
}

/** The season number of a fixed or cuts source, and the option to renumber its existing season. */
export function SeasonNumberField({
  source,
  draft,
  onDraft,
  clash,
  numberInvalid,
  ...state
}: RenumberState & {
  source: ShowSource;
  draft: SourceDraft;
  onDraft: (draft: SourceDraft) => void;
  clash: boolean;
  numberInvalid: boolean;
}) {
  const canMove = canMoveExisting(source, draft);
  return (
    <div className="space-y-1.5">
      <label className="flex items-center gap-2 text-sm">
        Season number
        <Input
          type="number"
          min={1}
          max={999}
          inputMode="numeric"
          aria-label="Season number"
          aria-invalid={clash || numberInvalid || undefined}
          disabled={numberLocked(source, draft)}
          value={draft.seasonNumber}
          onChange={(e) => onDraft({ ...draft, seasonNumber: e.target.value })}
          className="h-8 w-20 text-base tabular-nums md:text-sm pointer-coarse:h-11"
        />
      </label>
      {source.season_locked && !draft.moveExisting && (
        <p className="text-xs text-muted-foreground">
          This source&apos;s season already exists in the show, so its number cannot change
          {canMove ? " unless its videos move with it." : "."}
        </p>
      )}
      {canMove && <MoveOption source={source} draft={draft} onDraft={onDraft} state={state} />}
      {clash && (
        <p role="alert" className="text-xs text-destructive">
          This season number is already used in the show.
        </p>
      )}
      {numberInvalid && (
        <p role="alert" className="text-xs text-destructive">
          Use a season number from 1 to 999.
        </p>
      )}
    </div>
  );
}
