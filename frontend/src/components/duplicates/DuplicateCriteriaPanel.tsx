import { Plus, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { PercentSlider } from "@/components/QueryBuilder";
import { DateBasisChoice } from "@/components/duplicates/DateBasisChoice";
import { SharedAudioEditor } from "@/components/duplicates/SharedAudioEditor";
import { TapHint } from "@/components/TapHint";
import type { DuplicateCriteria } from "@/types/duplicate";
import { cn } from "@/lib/utils";
import { UnitInput } from "@/components/UnitInput";

const CATEGORY_COLOR = { free: "var(--px-cat-1)", extraction: "var(--px-cat-2)" } as const;

type Patch = Partial<DuplicateCriteria>;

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

// pHash Hamming threshold (0-64, lower = stricter) shown as a similarity %.
const phashPct = (threshold: number) => Math.round((1 - threshold / 64) * 100);
const phashThreshold = (pct: number) => Math.round((1 - pct / 100) * 64);

/** How many frames Visual compares: video only, a picture has one. */
function FrameChoice({
  criteria: c,
  onChange,
}: {
  criteria: DuplicateCriteria;
  onChange: (patch: Patch) => void;
}) {
  return (
    <>
      <ToggleGroup
        type="single"
        size="sm"
        variant="outline"
        className="justify-start"
        value={c.phash_mode}
        onValueChange={(v) => v && onChange({ phash_mode: v as DuplicateCriteria["phash_mode"] })}
      >
        <ToggleGroupItem value="all_frames" className="pointer-coarse:h-11">
          All frames
        </ToggleGroupItem>
        <ToggleGroupItem value="first_frame" className="pointer-coarse:h-11">
          First frame only
        </ToggleGroupItem>
      </ToggleGroup>
      <div
        className={cn("flex items-center gap-2", c.phash_mode === "first_frame" && "opacity-40")}
      >
        <span className="text-xs text-muted-foreground">Frames per video</span>
        <input
          type="number"
          min={4}
          max={64}
          disabled={c.phash_mode === "first_frame"}
          value={c.phash_frames}
          onChange={(e) =>
            onChange({ phash_frames: Math.min(64, Math.max(4, Number(e.target.value))) })
          }
          className="w-16 rounded-md border border-border bg-muted px-2 py-1 text-sm text-foreground tabular-nums disabled:cursor-not-allowed"
        />
      </div>
    </>
  );
}

/** The criteria that mean something for a picture. */
const IMAGE_FLAGS: ReadonlySet<keyof DuplicateCriteria> = new Set<keyof DuplicateCriteria>([
  "use_size",
  "use_resolution",
  "use_content_date",
  "use_orientation",
  "use_filename",
  "use_phash",
]);

type CritDef = {
  flag: keyof DuplicateCriteria;
  label: string;
  chipLabel?: (c: DuplicateCriteria) => string;
  category: "free" | "extraction";
  summary?: (c: DuplicateCriteria) => string | null;
  /** popover editor body (omit for a params-less criterion) */
  editor?: (
    c: DuplicateCriteria,
    onChange: (p: Patch) => void,
    images?: boolean,
  ) => React.ReactNode;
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
    flag: "use_resolution",
    label: "Resolution",
    category: "free",
    hint: "Exact width × height match.",
  },
  {
    flag: "use_content_date",
    label: "Date",
    chipLabel: (c) => (c.date_basis === "modified" ? "Date modified" : "Content date"),
    category: "free",
    hint: "Group files whose content date, or date modified, is within a window of each other.",
    summary: (c) => `±${Math.round(c.content_date_tolerance / 86400)}d`,
    editor: (c, onChange) => (
      <div className="space-y-2">
        <DateBasisChoice value={c.date_basis} onChange={(date_basis) => onChange({ date_basis })} />
        <ToleranceInput
          value={c.content_date_tolerance / 86400}
          onChange={(v) => onChange({ content_date_tolerance: v * 86400 })}
          unit="days"
          max={365}
        />
      </div>
    ),
  },
  {
    flag: "use_orientation",
    label: "Orientation",
    category: "free",
    hint: "Portrait / landscape / square must match.",
  },
  {
    flag: "use_bitrate",
    label: "Bitrate",
    category: "free",
    hint: "Group files with bitrate within a tolerance.",
    summary: (c) => `±${c.bitrate_tolerance_pct}%`,
    editor: (c, onChange) => (
      <PercentSlider
        leading={<span className="text-xs text-muted-foreground">Tolerance</span>}
        value={c.bitrate_tolerance_pct}
        onChange={(v) => onChange({ bitrate_tolerance_pct: v })}
      />
    ),
  },
  {
    flag: "use_filename",
    label: "Filename",
    category: "free",
    hint: "Share of words the two filenames have in common. Extensions are ignored.",
    summary: (c) => `≥${Math.round(c.filename_threshold * 100)}%`,
    editor: (c, onChange) => (
      <PercentSlider
        leading={<span className="text-xs text-muted-foreground">Min words shared</span>}
        value={Math.round(c.filename_threshold * 100)}
        onChange={(v) => onChange({ filename_threshold: v / 100 })}
      />
    ),
  },
  {
    flag: "use_byte_hash",
    label: "Byte hash",
    category: "extraction",
    hint: "Exact-copy check — no threshold.",
  },
  {
    flag: "use_phash",
    label: "Visual (pHash)",
    category: "extraction",
    hint: "Perceptual-hash similarity — catches re-encodes.",
    summary: (c) => `≥${phashPct(c.phash_threshold)}%`,
    editor: (c, onChange, images) => (
      <div className="flex flex-col gap-3">
        <PercentSlider
          leading={<span className="text-xs text-muted-foreground">Min similarity</span>}
          value={phashPct(c.phash_threshold)}
          onChange={(v) => onChange({ phash_threshold: phashThreshold(v) })}
        />
        {!images && <FrameChoice criteria={c} onChange={onChange} />}
      </div>
    ),
  },
  {
    flag: "use_audio",
    label: "Shared audio",
    category: "extraction",
    hint: "Finds files whose audio is found inside another's, such as a cut or an extended edition. Size, duration and visual would rule such files out, so turn those off.",
    summary: (c) => `≥${Math.round(c.audio_threshold * 100)}%`,
    editor: (c, onChange) => (
      <SharedAudioEditor settings={c} runLabel="Extract" onChange={onChange} />
    ),
  },
];

/**
 * Duplicate-detection criteria as a compact chip row (same visual language as
 * Cleanup's query builder). Every active criterion is ANDed — a file pair is a
 * duplicate only if it matches all of them. A criterion can't be added twice.
 */
export function DuplicateCriteriaPanel({
  criteria,
  onChange,
  images = false,
}: {
  criteria: DuplicateCriteria;
  onChange: (patch: Patch) => void;
  images?: boolean;
}) {
  const offered = images ? CRITERIA.filter((d) => IMAGE_FLAGS.has(d.flag)) : CRITERIA;
  const active = offered.filter((d) => criteria[d.flag]);
  const inactive = offered.filter((d) => !criteria[d.flag]);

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
                  {def.editor(criteria, onChange, images)}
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
              onClick={() => onChange({ [def.flag]: false } as Patch)}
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
                onClick={() => onChange({ [def.flag]: true } as Patch)}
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
