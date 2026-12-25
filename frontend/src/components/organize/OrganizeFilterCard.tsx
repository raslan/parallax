import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SmartSelect, type SmartSelectOption } from "@/components/SmartSelect";
import { Tip } from "@/components/Tip";
import { NameGroupChips } from "@/components/organize/NameGroupChips";

/** What View & Filter has no place for: the common-name chips and the selection shortcuts. */
export function OrganizeFilterCard({
  stillLoading,
  redact,
  fileNames,
  onPickName,
  smartOptions,
  visibleCount,
  hasSelection,
  onInvert,
  onClear,
}: {
  stillLoading: number;
  redact: boolean;
  fileNames: string[];
  onPickName: (text: string) => void;
  smartOptions: SmartSelectOption[];
  visibleCount: number;
  hasSelection: boolean;
  onInvert: () => void;
  onClear: () => void;
}) {
  return (
    <div className="space-y-3 rounded-lg border bg-card p-4">
      {stillLoading > 0 && (
        <p
          role="status"
          className="flex animate-fade-in items-center gap-1.5 text-xs text-muted-foreground"
        >
          <Loader2 className="h-3 w-3 animate-spin" />
          <span className="tabular-nums">{stillLoading.toLocaleString()}</span> still loading,
          matches may grow as file details arrive
        </p>
      )}
      {!redact && <NameGroupChips names={fileNames} onPick={onPickName} />}
      <div className="flex flex-wrap items-stretch gap-2">
        <SmartSelect options={smartOptions} />
        <div className="flex items-center gap-1">
          <Tip label="Select the shown files that are not selected, and deselect the rest">
            <Button
              variant="outline"
              size="sm"
              className="pointer-coarse:h-11"
              disabled={visibleCount === 0}
              onClick={onInvert}
            >
              Invert
            </Button>
          </Tip>
          <Button
            variant="ghost"
            size="sm"
            className="pointer-coarse:h-11"
            disabled={!hasSelection}
            onClick={onClear}
          >
            Clear
          </Button>
        </div>
      </div>
    </div>
  );
}
