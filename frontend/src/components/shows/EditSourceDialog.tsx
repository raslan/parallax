import { Loader2 } from "lucide-react";
import { FitDialogContent } from "@/components/FitDialogContent";
import { HoldField, SectionsField, SeasonsRuleField } from "@/components/shows/SourceFields";
import { Button } from "@/components/ui/button";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ruleOfChoice } from "@/lib/showSources";
import type { SourceDraft } from "@/lib/editSource";
import type { SectionChange, ShowSource, SourceChangePreview } from "@/types/shows";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function SectionLine({
  label,
  change,
  loading,
  failed,
  onSelect,
}: {
  label: string;
  change: SectionChange | null | undefined;
  loading: boolean;
  failed: boolean;
  onSelect: (ids: number[]) => void;
}) {
  if (loading) {
    return (
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        Counting {label}…
      </p>
    );
  }
  if (failed || (change && change.direction === "on" && change.count === null)) {
    return (
      <p className="text-xs text-muted-foreground">
        {label}: the number of videos could not be counted. You can still save.
      </p>
    );
  }
  if (!change) return null;
  if (change.direction === "on") {
    return (
      <p className="text-xs text-muted-foreground">
        {change.supported
          ? `${label}: ${plural(change.count ?? 0, "more video")} would be fetched on the next sync.`
          : `${label}: this link has no such tab, so nothing changes.`}
      </p>
    );
  }
  const held = change.held > 0 ? ` ${plural(change.held, "video")} held for review stay too.` : "";
  return (
    <div className="space-y-1 text-xs text-muted-foreground">
      <p>
        {change.count
          ? `${label}: ${plural(change.count, "video")} already in the show will stay.`
          : `${label}: none are in the show yet.`}
        {held}
      </p>
      {change.episode_ids.length > 0 && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="pointer-coarse:h-11"
          onClick={() => onSelect(change.episode_ids)}
        >
          Select them in the episode list
        </Button>
      )}
    </div>
  );
}

const hasSections = (s: ShowSource) => s.kind === "channel" || s.include_shorts || s.include_live;

export interface EditSourceDialogProps {
  source: ShowSource | null;
  draft: SourceDraft | null;
  onDraft: (draft: SourceDraft) => void;
  preview: SourceChangePreview | undefined;
  previewLoading: boolean;
  previewFailed: boolean;
  clash: boolean;
  numberInvalid: boolean;
  canSave: boolean;
  saving: boolean;
  onCancel: () => void;
  onSave: () => void;
  onSelect: (ids: number[]) => void;
}

/** Edit what a source does from now on. The page owns the draft and every request. */
export function EditSourceDialog(p: EditSourceDialogProps) {
  const { source, draft } = p;
  const rule = draft ? ruleOfChoice(draft.seasonsChoice) : "fixed";
  const showNumber = rule === "fixed" || rule === "cuts";
  const showSections = source && hasSections(source);
  return (
    <Dialog open={source !== null} onOpenChange={(open) => !open && p.onCancel()}>
      <FitDialogContent onClose={p.onCancel} className="sm:max-w-xl wrap-anywhere">
        {source && draft && (
          <div className="space-y-4">
            <DialogHeader>
              <DialogTitle>Edit source</DialogTitle>
              <p className="text-sm text-muted-foreground">{source.title}</p>
              <p className="text-sm text-muted-foreground">
                Changes apply to future syncs only. Nothing already in the show, held for review or
                recorded is moved, renamed, deleted or fetched again.
              </p>
            </DialogHeader>

            {source.kind !== "video" && (
              <SeasonsRuleField
                value={draft.seasonsChoice}
                onChange={(seasonsChoice) => p.onDraft({ ...draft, seasonsChoice })}
                oneSeasonLabel="One season"
              />
            )}

            {showNumber && (
              <div className="space-y-1.5">
                <label className="flex items-center gap-2 text-sm">
                  Season number
                  <Input
                    type="number"
                    min={1}
                    max={999}
                    inputMode="numeric"
                    aria-label="Season number"
                    aria-invalid={p.clash || p.numberInvalid || undefined}
                    disabled={source.season_locked}
                    value={draft.seasonNumber}
                    onChange={(e) => p.onDraft({ ...draft, seasonNumber: e.target.value })}
                    className="h-8 w-20 text-base tabular-nums md:text-sm pointer-coarse:h-11"
                  />
                </label>
                {source.season_locked && (
                  <p className="text-xs text-muted-foreground">
                    This source&apos;s season already exists in the show, so its number cannot
                    change.
                  </p>
                )}
                {p.clash && (
                  <p role="alert" className="text-xs text-destructive">
                    This season number is already used in the show.
                  </p>
                )}
                {p.numberInvalid && (
                  <p role="alert" className="text-xs text-destructive">
                    Use a season number from 1 to 999.
                  </p>
                )}
              </div>
            )}

            <HoldField value={draft.hold} onChange={(hold) => p.onDraft({ ...draft, hold })} />

            {showSections && (
              <div className="space-y-2">
                <SectionsField
                  shorts={draft.shorts}
                  live={draft.live}
                  onShorts={(shorts) => p.onDraft({ ...draft, shorts })}
                  onLive={(live) => p.onDraft({ ...draft, live })}
                />
                {draft.shorts !== source.include_shorts && (
                  <SectionLine
                    label="Shorts"
                    change={p.preview?.shorts}
                    loading={p.previewLoading}
                    failed={p.previewFailed}
                    onSelect={p.onSelect}
                  />
                )}
                {draft.live !== source.include_live && (
                  <SectionLine
                    label="Live streams"
                    change={p.preview?.live}
                    loading={p.previewLoading}
                    failed={p.previewFailed}
                    onSelect={p.onSelect}
                  />
                )}
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="pointer-coarse:h-11"
                onClick={p.onCancel}
              >
                Cancel
              </Button>
              <Button
                type="button"
                disabled={!p.canSave}
                className="pointer-coarse:h-11"
                onClick={p.onSave}
              >
                {p.saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Save changes
              </Button>
            </DialogFooter>
          </div>
        )}
      </FitDialogContent>
    </Dialog>
  );
}
