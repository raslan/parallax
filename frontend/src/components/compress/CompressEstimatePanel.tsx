import { useState } from "react";
import { SettingsSheetTrigger } from "@/components/SettingsSheetTrigger";
import type { VideoFile } from "@/types/file";
import type { CompressAudioOptions, CompressCodec, ResolutionPreset } from "@/types/compress";
import { usesQuality, type AudioPick } from "@/lib/compressAudio";
import { KeepOriginalsToggle } from "@/components/KeepOriginalsToggle";
import { RadioToggle } from "@/components/RadioToggle";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Checkbox } from "@/components/ui/checkbox";
import { LabeledSlider } from "@/components/LabeledSlider";
import {
  Sheet,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { PanelSheetContent } from "@/components/PanelSheetContent";
import { cn } from "@/lib/utils";
import { formatSize } from "@/lib/format";
import { estimateLabel } from "@/lib/compressEstimate";

type QualityTier = { label: string; color: string };

const CRF_TIERS: Record<string, Array<{ max: number } & QualityTier>> = {
  h264: [
    { max: 17, label: "Visually lossless", color: "text-emerald-400" },
    { max: 23, label: "High quality", color: "text-green-400" },
    { max: 28, label: "Good quality", color: "text-yellow-400" },
    { max: 35, label: "Noticeable loss", color: "text-orange-400" },
    { max: 51, label: "Severe degradation", color: "text-red-400" },
  ],
  hevc: [
    { max: 20, label: "Visually lossless", color: "text-emerald-400" },
    { max: 28, label: "High quality", color: "text-green-400" },
    { max: 35, label: "Good quality", color: "text-yellow-400" },
    { max: 42, label: "Noticeable loss", color: "text-orange-400" },
    { max: 51, label: "Severe degradation", color: "text-red-400" },
  ],
  av1: [
    { max: 25, label: "Visually lossless", color: "text-emerald-400" },
    { max: 35, label: "High quality", color: "text-green-400" },
    { max: 45, label: "Good quality", color: "text-yellow-400" },
    { max: 55, label: "Noticeable loss", color: "text-orange-400" },
    { max: 63, label: "Severe degradation", color: "text-red-400" },
  ],
};

function getCrfTier(codec: string, crf: number): QualityTier {
  const tiers = CRF_TIERS[codec] ?? CRF_TIERS.h264!;
  return tiers.find((t) => crf <= t.max) ?? tiers[tiers.length - 1]!;
}

function pictureDetails(crf: number, speed: string | false, resolution?: ResolutionPreset) {
  const cap = resolution && resolution.id !== "original" && `max ${resolution.label}`;
  return [`CRF ${crf}`, speed, cap];
}

const AUDIO_MODE_OPTIONS = [
  {
    id: "auto",
    label: "Auto",
    hint: "Copies every track a browser can play and converts only the rest (AC3, DTS, TrueHD and similar) to AAC. Nothing else changes.",
  },
  {
    id: "copy",
    label: "Copy",
    hint: "Leaves every audio track as it is, unless it is combined or repaired below.",
  },
  {
    id: "reencode",
    label: "Re-encode",
    hint: "Converts every track to AAC at the quality below. A track already AAC at or under that quality is copied, so audio is never made worse for nothing.",
  },
];

const AUDIO_QUALITY_LABELS: Record<string, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
};

type CombineCounts = { combined: number; skipped: number } | null;

function CombineTracks({
  checked,
  onChange,
  counts,
  error,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  counts: CombineCounts;
  error: string | null;
}) {
  return (
    <div>
      <label className="flex items-center gap-2 text-xs pointer-coarse:min-h-11">
        <Checkbox checked={checked} onCheckedChange={(v) => onChange(v === true)} />
        Combine audio tracks
      </label>
      {checked && counts && (
        <p className="mt-1 pl-6 text-2xs text-muted-foreground">
          {`${counts.combined} will be combined, ${counts.skipped} skipped (languages differ)`}
        </p>
      )}
      {checked && error && (
        <p role="alert" className="mt-1 pl-6 text-2xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function RepairAudio({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div>
      <label className="flex items-center gap-2 text-xs pointer-coarse:min-h-11">
        <Checkbox checked={checked} onCheckedChange={(v) => onChange(v === true)} />
        Repair audio
      </label>
      <p className="mt-1 pl-6 text-2xs text-muted-foreground">
        For files that stop or skip partway through. Unreadable parts of the audio are replaced with
        silence, and every track is converted, whatever is picked above.
      </p>
    </div>
  );
}

/** "Copy video" has no encoder, so it names none. */
function CodecHeading({ encoder }: { encoder?: string }) {
  return (
    <div>
      <p className="text-xs font-medium text-foreground">
        Target codec
        {encoder && (
          <span className="ml-2 font-mono text-3xs text-muted-foreground">via {encoder}</span>
        )}
      </p>
      <p className="mt-0.5 text-2xs text-muted-foreground">Output video format</p>
    </div>
  );
}

export function CompressEstimatePanel({
  codecs,
  codec,
  onCodecChange,
  speed,
  onSpeedChange,
  showSpeed,
  crf,
  onCrfChange,
  crfRange,
  keepOriginal,
  onKeepOriginalChange,
  resolutions,
  maxResolution,
  onMaxResolutionChange,
  audioOptions,
  audio,
  onAudioChange,
  combineCounts,
  combineError,
  files,
  selectedCount,
  viewTotalSize,
  viewEstSize,
  viewSavingsPct,
  totalSourceSize,
  totalEstSize,
  totalSavingsPct,
  viewRoughFiles,
  totalRoughFiles,
}: {
  codecs: CompressCodec[];
  codec: string;
  onCodecChange: (id: string) => void;
  speed: string;
  onSpeedChange: (s: string) => void;
  /** False when the active encoder (QSV, VAAPI) has no speed presets. */
  showSpeed: boolean;
  crf: number;
  onCrfChange: (n: number) => void;
  crfRange: { min: number; max: number };
  keepOriginal: boolean;
  onKeepOriginalChange: (v: boolean) => void;
  resolutions: ResolutionPreset[];
  maxResolution: string;
  onMaxResolutionChange: (id: string) => void;
  audioOptions: CompressAudioOptions | undefined;
  audio: AudioPick;
  onAudioChange: (a: AudioPick) => void;
  /** How many of the selected files (or of those in view) combine; null until known. */
  combineCounts: CombineCounts;
  combineError: string | null;
  files: VideoFile[] | null;
  selectedCount: number;
  viewTotalSize: number;
  viewEstSize: number;
  viewSavingsPct: number;
  totalSourceSize: number;
  totalEstSize: number;
  totalSavingsPct: number;
  viewRoughFiles: number;
  totalRoughFiles: number;
}) {
  const [open, setOpen] = useState(false);
  const selectedCodec = codecs.find((c) => c.id === codec);
  const selectedResolution = resolutions.find((r) => r.id === maxResolution);
  const tier = getCrfTier(codec, crf);
  const copying = codec === "copy";
  const pictureSection = cn("space-y-2 px-4 py-4", copying && "hidden");

  const estimateCards: {
    label: string;
    value: string;
    sub: string;
    accent?: boolean;
    warn?: boolean;
  }[] = files
    ? [
        {
          label: "In view",
          value: formatSize(viewTotalSize),
          sub: `${files.length} file${files.length !== 1 ? "s" : ""}`,
        },
        {
          label: "Selected",
          value: formatSize(totalSourceSize),
          sub: `${selectedCount} file${selectedCount !== 1 ? "s" : ""}`,
        },
        {
          label: "Estimated output",
          value: selectedCount > 0 ? formatSize(totalEstSize) : formatSize(viewEstSize),
          sub: selectedCount > 0 ? "for selection" : "if all selected",
        },
        (() => {
          const useSelection = selectedCount > 0;
          const src = useSelection ? totalSourceSize : viewTotalSize;
          const est = useSelection ? totalEstSize : viewEstSize;
          const diff = src - est;
          const pct = useSelection ? totalSavingsPct : viewSavingsPct;
          // The same wording as each row: a small change reads "About the same", not a warning.
          const tone = estimateLabel(est, src).tone;
          const rough = (useSelection ? totalRoughFiles : viewRoughFiles) > 0;
          const base =
            tone === "grow"
              ? `Files would grow ${Math.abs(pct)}% — try a higher CRF`
              : tone === "same"
                ? "About the same size · est. ±20%"
                : `${pct}% reduction · est. ±20%`;
          return {
            label: "Estimated savings",
            value: diff < 0 ? `+${formatSize(Math.abs(diff))}` : `−${formatSize(diff)}`,
            sub: rough ? `${base} · includes rough guesses` : base,
            accent: tone === "shrink",
            warn: tone === "grow",
          } as { label: string; value: string; sub: string; accent?: boolean; warn?: boolean };
        })(),
      ]
    : [];

  return (
    <TooltipProvider delayDuration={150}>
      <div className="shrink-0 space-y-3">
        <div className="rounded-lg border bg-card px-4 py-3">
          <KeepOriginalsToggle
            checked={keepOriginal}
            onChange={onKeepOriginalChange}
            hint="Move source to _originals/ before replacing — restore or free space later"
          />
        </div>

        {/* Trigger — current output at a glance; opens the non-modal settings drawer
            (page stays interactive, so the estimate keeps updating as files are selected) */}
        <Sheet open={open} onOpenChange={setOpen} modal={false}>
          <SheetTrigger asChild>
            <SettingsSheetTrigger
              action="Encoding settings"
              value={selectedCodec?.label ?? codec.toUpperCase()}
              details={[
                ...(copying ? [] : pictureDetails(crf, showSpeed && speed, selectedResolution)),
                `audio ${AUDIO_MODE_OPTIONS.find((m) => m.id === audio.mode)?.label}`,
                audio.combine && "combine tracks",
                audio.repair && "repair audio",
              ]}
            />
          </SheetTrigger>

          <PanelSheetContent
            overlay={false}
            onInteractOutside={() => setOpen(false)}
            className="w-136 max-w-[92vw] gap-4 bg-card sm:w-152"
          >
            <SheetHeader>
              <SheetTitle>Encoding settings</SheetTitle>
              <SheetDescription>
                Codec, speed, and quality — with a live size estimate for the files in view.
              </SheetDescription>
            </SheetHeader>

            <div className="space-y-4">
              <div className="divide-y divide-border/40 rounded-lg border border-border/50 bg-muted/10">
                <div className="space-y-2 px-4 py-4">
                  <CodecHeading encoder={selectedCodec?.encoder} />
                  <RadioToggle
                    value={codec}
                    onChange={onCodecChange}
                    options={codecs.map((c) => ({ id: c.id, label: c.label, hint: c.description }))}
                  />
                </div>

                {/* Speed (QSV and VAAPI have no presets, so the block is hidden) */}
                {showSpeed && (
                  <div className="space-y-2 px-4 py-4">
                    <div>
                      <p className="text-xs font-medium text-foreground">Encoding speed</p>
                      <p className="mt-0.5 text-2xs text-muted-foreground">
                        Slower = smaller file, more time.
                      </p>
                    </div>
                    <RadioToggle
                      value={speed}
                      onChange={onSpeedChange}
                      options={[
                        { id: "slow", label: "Slow" },
                        { id: "medium", label: "Medium" },
                        { id: "fast", label: "Fast" },
                      ]}
                    />
                  </div>
                )}

                <div className={pictureSection}>
                  <div>
                    <p className="text-xs font-medium text-foreground">Quality (CRF)</p>
                    <p className="mt-0.5 text-2xs text-muted-foreground">
                      Lower = better quality, larger file. Each +6 roughly halves the bitrate.
                    </p>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="font-mono text-2xl font-light tabular-nums text-foreground">
                      {crf}
                    </span>
                    <span className={cn("text-sm font-medium", tier.color)}>({tier.label})</span>
                  </div>
                  <LabeledSlider
                    label="Quality (CRF)"
                    min={crfRange.min}
                    max={crfRange.max}
                    step={1}
                    value={crf}
                    onChange={onCrfChange}
                    data-testid="crf-slider"
                  />
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>{crfRange.min} — lossless</span>
                    <span>{crfRange.max} — smallest</span>
                  </div>
                </div>

                <div className={pictureSection}>
                  <div>
                    <p className="text-xs font-medium text-foreground">Max resolution</p>
                    <p className="mt-0.5 text-2xs text-muted-foreground">
                      Downscale sources above this size (short side) — an approximation, not an
                      exact pixel match. Quality stays governed by CRF above.
                    </p>
                  </div>
                  <RadioToggle
                    value={maxResolution}
                    onChange={onMaxResolutionChange}
                    options={resolutions.map((r) => ({ id: r.id, label: r.label }))}
                  />
                </div>

                {/* Audio: applies to every audio track, each judged on its own */}
                <div className="space-y-3 px-4 py-4">
                  <div>
                    <p className="text-xs font-medium text-foreground">Audio</p>
                    <p className="mt-0.5 text-2xs text-muted-foreground">
                      Decided per track, so a file with two languages keeps both. Everything else in
                      the file is kept as is.
                    </p>
                  </div>
                  <RadioToggle
                    value={audio.mode}
                    onChange={(mode) => onAudioChange({ ...audio, mode })}
                    options={AUDIO_MODE_OPTIONS}
                  />
                  {usesQuality(audio) && audioOptions && (
                    <>
                      <div className="space-y-2">
                        <p className="text-2xs text-muted-foreground">
                          Converted tracks become AAC at this quality: per stereo track, double for
                          surround, and never above a track's own bitrate.
                        </p>
                        <RadioToggle
                          value={audio.quality}
                          onChange={(quality) => onAudioChange({ ...audio, quality })}
                          options={audioOptions.qualities.map((q) => ({
                            id: q.id,
                            label: AUDIO_QUALITY_LABELS[q.id] ?? q.id,
                            detail: `${q.kbps}k`,
                          }))}
                        />
                      </div>
                      <div className="space-y-2">
                        <p className="text-2xs text-muted-foreground">Surround tracks</p>
                        <RadioToggle
                          value={audio.stereo ? "stereo" : "keep"}
                          onChange={(v) => onAudioChange({ ...audio, stereo: v === "stereo" })}
                          options={[
                            { id: "keep", label: "Keep channels" },
                            {
                              id: "stereo",
                              label: "Fold to stereo",
                              hint: "Smaller, and plays the same on any device. 5.1 and 7.1 tracks being converted become two channels.",
                            },
                          ]}
                        />
                      </div>
                    </>
                  )}
                  <CombineTracks
                    checked={audio.combine}
                    onChange={(combine) => onAudioChange({ ...audio, combine })}
                    counts={combineCounts}
                    error={combineError}
                  />
                  <RepairAudio
                    checked={audio.repair}
                    onChange={(repair) => onAudioChange({ ...audio, repair })}
                  />
                </div>
              </div>

              {files && (
                <div className="grid grid-cols-2 gap-3">
                  {estimateCards.map(({ label, value, sub, accent, warn }) => (
                    <div
                      key={label}
                      className={cn(
                        "rounded-lg border bg-muted/10 px-4 py-3",
                        warn ? "border-orange-500/30" : "border-border/50",
                      )}
                    >
                      <p className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                        {label}
                      </p>
                      <p
                        className={cn(
                          "mt-1 text-xl font-light tabular-nums",
                          warn ? "text-orange-400" : accent ? "text-green-400" : "text-foreground",
                        )}
                      >
                        {value}
                      </p>
                      <p className="mt-0.5 text-2xs text-muted-foreground">{sub}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </PanelSheetContent>
        </Sheet>
      </div>
    </TooltipProvider>
  );
}
