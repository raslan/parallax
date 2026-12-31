import { CriteriaOptions, type CritDef } from "@/components/duplicates/CriteriaOptions";
import { DateBasisChoice } from "@/components/duplicates/DateBasisChoice";
import { SharedAudioEditor } from "@/components/duplicates/SharedAudioEditor";
import type { useDrawer } from "@/hooks/useDrawer";
import type { AudioDuplicateCriteria } from "@/types/audioDuplicate";
import { UnitInput } from "@/components/UnitInput";

function ToleranceInput({
  value,
  onChange,
  unit,
  max = 3600,
}: {
  value: number;
  onChange: (v: number) => void;
  unit: string;
  max?: number;
}) {
  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground">
      <span>±</span>
      <UnitInput
        min={0}
        max={max}
        step={0.5}
        value={value}
        onChange={(e) => onChange(Math.max(0, Number(e.target.value)))}
        unit={unit}
        className="w-24"
      />
    </div>
  );
}

const CRITERIA: CritDef<AudioDuplicateCriteria>[] = [
  {
    flag: "use_size",
    category: "free",
    hint: "Files must share the same byte size.",
  },
  {
    flag: "use_duration",
    category: "free",
    hint: "Group files with near-equal runtime.",
    summary: (c) => `±${c.duration_tolerance}s`,
    editor: (c, onChange) => (
      <ToleranceInput
        value={c.duration_tolerance}
        onChange={(v) => onChange({ duration_tolerance: v })}
        unit="seconds"
      />
    ),
  },
  {
    flag: "use_content_date",
    category: "free",
    hint: "Group files whose content date, or date modified, is within a window of each other.",
    summary: (c) => `±${c.content_date_tolerance}s`,
    editor: (c, onChange) => (
      <div className="space-y-2">
        <DateBasisChoice value={c.date_basis} onChange={(date_basis) => onChange({ date_basis })} />
        <ToleranceInput
          value={c.content_date_tolerance}
          onChange={(v) => onChange({ content_date_tolerance: v })}
          unit="seconds"
        />
      </div>
    ),
  },
  {
    flag: "use_audio",
    category: "extraction",
    hint: "Finds tracks whose audio is found inside another's, such as an edit or a longer version. Duration would rule such tracks out, so turn it off.",
    summary: (c) => `≥${Math.round(c.audio_threshold * 100)}%`,
    editor: (c, onChange) => (
      <SharedAudioEditor settings={c} runLabel="Find duplicates" onChange={onChange} />
    ),
  },
];

/** The audio page's criteria, for its Options drawer. */
export function AudioDuplicateCriteriaPanel({
  criteria,
  onChange,
  drawer,
}: {
  criteria: AudioDuplicateCriteria;
  onChange: (c: AudioDuplicateCriteria) => void;
  drawer: Pick<ReturnType<typeof useDrawer>, "sections">;
}) {
  return (
    <CriteriaOptions
      defs={CRITERIA}
      criteria={criteria}
      onChange={(p) => onChange({ ...criteria, ...p })}
      drawer={drawer}
      runLabel="Find duplicates"
    />
  );
}
