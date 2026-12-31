import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { PercentSlider } from "@/components/QueryBuilder";
import { CriteriaOptions, type CritDef } from "@/components/duplicates/CriteriaOptions";
import { DateBasisChoice } from "@/components/duplicates/DateBasisChoice";
import { SharedAudioEditor } from "@/components/duplicates/SharedAudioEditor";
import type { useDrawer } from "@/hooks/useDrawer";
import type { DuplicateCriteria } from "@/types/duplicate";
import { cn } from "@/lib/utils";
import { UnitInput } from "@/components/UnitInput";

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

const criteriaDefs = (images: boolean): CritDef<DuplicateCriteria>[] => {
  const all: CritDef<DuplicateCriteria>[] = [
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
      flag: "use_resolution",
      category: "free",
      hint: "Exact width × height match.",
    },
    {
      flag: "use_content_date",
      category: "free",
      hint: "Group files whose content date, or date modified, is within a window of each other.",
      summary: (c) => `±${Math.round(c.content_date_tolerance / 86400)}d`,
      editor: (c, onChange) => (
        <div className="space-y-2">
          <DateBasisChoice
            value={c.date_basis}
            onChange={(date_basis) => onChange({ date_basis })}
          />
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
      category: "free",
      hint: "Portrait / landscape / square must match.",
    },
    {
      flag: "use_bitrate",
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
      category: "extraction",
      hint: "Exact-copy check — no threshold.",
    },
    {
      flag: "use_phash",
      category: "extraction",
      hint: "Perceptual-hash similarity — catches re-encodes.",
      summary: (c) => `≥${phashPct(c.phash_threshold)}%`,
      editor: (c, onChange) => (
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
      category: "extraction",
      hint: "Finds files whose audio is found inside another's, such as a cut or an extended edition. Size, duration and visual would rule such files out, so turn those off.",
      summary: (c) => `≥${Math.round(c.audio_threshold * 100)}%`,
      editor: (c, onChange) => (
        <SharedAudioEditor settings={c} runLabel="Extract" onChange={onChange} />
      ),
    },
  ];
  return images ? all.filter((d) => IMAGE_FLAGS.has(d.flag)) : all;
};

/** The video and image pages' criteria, for their Options drawer. */
export function DuplicateCriteriaPanel({
  criteria,
  onChange,
  drawer,
  images = false,
}: {
  criteria: DuplicateCriteria;
  onChange: (patch: Patch) => void;
  drawer: Pick<ReturnType<typeof useDrawer>, "sections">;
  images?: boolean;
}) {
  return (
    <CriteriaOptions
      defs={criteriaDefs(images)}
      criteria={criteria}
      onChange={onChange}
      drawer={drawer}
      runLabel="Extract"
    />
  );
}
