import { ChoiceGroup } from "@/components/ChoiceGroup";
import { Checkbox } from "@/components/ui/checkbox";
import type { SeasonsChoice } from "@/lib/showSources";

const LABEL = "text-xs font-medium uppercase tracking-widest text-muted-foreground";

/** How a source's videos are sorted into seasons. Shared by Add source and Edit source. */
export function SeasonsRuleField({
  value,
  onChange,
  oneSeasonLabel,
}: {
  value: SeasonsChoice;
  onChange: (value: SeasonsChoice) => void;
  oneSeasonLabel: string;
}) {
  return (
    <div className="space-y-1.5">
      <p className={LABEL}>Seasons</p>
      <ChoiceGroup
        label="Seasons"
        value={value}
        onChange={onChange}
        options={[
          { value: "playlist", label: oneSeasonLabel },
          { value: "uploader", label: "By uploader" },
          { value: "year", label: "By upload year" },
          { value: "cuts", label: "Split at videos I pick" },
        ]}
      />
    </div>
  );
}

/** Whether new videos are filed straight away or wait for a look. */
export function HoldField({
  value,
  onChange,
}: {
  value: boolean;
  onChange: (hold: boolean) => void;
}) {
  return (
    <div className="space-y-1.5">
      <p className={LABEL}>New videos</p>
      <ChoiceGroup
        label="New videos"
        value={value}
        onChange={onChange}
        options={[
          { value: false, label: "File directly" },
          { value: true, label: "Hold for review" },
        ]}
      />
    </div>
  );
}

/** The Shorts and live streams ticks of a channel. */
export function SectionsField({
  shorts,
  live,
  onShorts,
  onLive,
}: {
  shorts: boolean;
  live: boolean;
  onShorts: (on: boolean) => void;
  onLive: (on: boolean) => void;
}) {
  return (
    <div className="flex flex-wrap gap-x-6 gap-y-1">
      <label className="flex items-center gap-2 text-sm pointer-coarse:min-h-11">
        <Checkbox
          checked={shorts}
          onCheckedChange={(v) => onShorts(v === true)}
          className="touch-target"
        />
        Shorts
      </label>
      <label className="flex items-center gap-2 text-sm pointer-coarse:min-h-11">
        <Checkbox
          checked={live}
          onCheckedChange={(v) => onLive(v === true)}
          className="touch-target"
        />
        Live streams
      </label>
    </div>
  );
}
