import { Plus, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DateBasisChoice } from "@/components/duplicates/DateBasisChoice";
import { SharedAudioEditor } from "@/components/duplicates/SharedAudioEditor";
import { TapHint } from "@/components/TapHint";
import type { AudioDuplicateCriteria } from "@/types/audioDuplicate";
import { UnitInput } from "@/components/UnitInput";

const CATEGORY_COLOR = { free: "var(--px-cat-1)", extraction: "var(--px-cat-2)" } as const;

type Patch = Partial<AudioDuplicateCriteria>;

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

type CritDef = {
  flag: keyof AudioDuplicateCriteria;
  label: string;
  /** what the active chip says when it depends on the criteria (the date being compared) */
  chipLabel?: (c: AudioDuplicateCriteria) => string;
  category: "free" | "extraction";
  summary?: (c: AudioDuplicateCriteria) => string | null;
  editor?: (c: AudioDuplicateCriteria, onChange: (p: Patch) => void) => React.ReactNode;
  hint: string;
};

const CRITERIA: CritDef[] = [
  {
    flag: "use_size",
    label: "Exact size",
    category: "free",
    hint: "Files must share the same byte size.",
  },
  {
    flag: "use_duration",
    label: "Duration",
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
    label: "Date",
    chipLabel: (c) => (c.date_basis === "modified" ? "Date modified" : "Content date"),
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
    label: "Shared audio",
    category: "extraction",
    hint: "Finds tracks whose audio is found inside another's, such as an edit or a longer version. Duration would rule such tracks out, so turn it off.",
    summary: (c) => `≥${Math.round(c.audio_threshold * 100)}%`,
    editor: (c, onChange) => (
      <SharedAudioEditor settings={c} runLabel="Find duplicates" onChange={onChange} />
    ),
  },
];

/**
 * Audio duplicate-detection criteria as a compact chip row — same visual
 * language as the video Duplicates page's `DuplicateCriteriaPanel`. Every
 * active criterion is ANDed; a criterion can't be added twice.
 */
export function AudioDuplicateCriteriaPanel({
  criteria,
  onChange,
}: {
  criteria: AudioDuplicateCriteria;
  onChange: (c: AudioDuplicateCriteria) => void;
}) {
  const patch = (p: Patch) => onChange({ ...criteria, ...p });
  const active = CRITERIA.filter((d) => criteria[d.flag]);
  const inactive = CRITERIA.filter((d) => !criteria[d.flag]);

  return (
    <div className="flex flex-wrap items-center gap-2">
      {active.map((def) => {
        const summary = def.summary?.(criteria) ?? null;
        const chipName = def.chipLabel?.(criteria) ?? def.label;
        return (
          <div
            key={String(def.flag)}
            className="flex items-stretch overflow-hidden rounded-md border text-sm"
            style={{ borderLeft: `3px solid ${CATEGORY_COLOR[def.category]}` }}
          >
            {def.editor ? (
              <Popover>
                <PopoverTrigger asChild>
                  <button className="flex items-center gap-2 px-3 py-1.5 transition-colors hover:bg-muted/50 pointer-coarse:min-h-11">
                    <span className="font-medium">{chipName}</span>
                    {summary && (
                      <span className="font-mono text-xs text-muted-foreground">{summary}</span>
                    )}
                  </button>
                </PopoverTrigger>
                {/* The longer editors do not fit a phone's height: they scroll. */}
                <PopoverContent
                  align="start"
                  className="max-h-(--radix-popover-content-available-height) w-[20rem] overflow-y-auto p-3"
                >
                  <p className="text-sm font-semibold">{def.label}</p>
                  <p className="mb-3 mt-0.5 text-2xs text-muted-foreground/70">{def.hint}</p>
                  {def.editor(criteria, patch)}
                </PopoverContent>
              </Popover>
            ) : (
              <TapHint content={def.hint}>
                <span
                  className="flex items-center px-3 py-1.5 font-medium pointer-coarse:min-h-11"
                  title={def.hint}
                >
                  {chipName}
                </span>
              </TapHint>
            )}
            <button
              type="button"
              onClick={() => patch({ [def.flag]: false } as Patch)}
              title={`Remove ${chipName}`}
              className="flex w-8 items-center justify-center border-l text-muted-foreground hover:bg-destructive/20 hover:text-destructive pointer-coarse:w-11"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}

      {inactive.length > 0 && (
        <Popover>
          <PopoverTrigger asChild>
            <button className="flex items-center gap-1.5 rounded-md border border-dashed border-border px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:border-solid hover:text-foreground pointer-coarse:min-h-11">
              <Plus className="h-3.5 w-3.5" />
              Add criterion
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            className="max-h-(--radix-popover-content-available-height) w-72 overflow-y-auto p-1"
          >
            {inactive.map((def) => (
              <button
                key={String(def.flag)}
                type="button"
                onClick={() => patch({ [def.flag]: true } as Patch)}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm transition-colors hover:bg-accent pointer-coarse:min-h-11"
              >
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ background: CATEGORY_COLOR[def.category] }}
                />
                <span className="flex-1">{def.label}</span>
              </button>
            ))}
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}
