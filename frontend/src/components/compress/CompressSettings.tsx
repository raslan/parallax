import { SettingsColumns } from "@/components/drawer/SettingsColumns";
import { SettingsSection } from "@/components/drawer/SettingsSection";
import { KeepOriginalsToggle } from "@/components/KeepOriginalsToggle";
import { LabeledSlider } from "@/components/LabeledSlider";
import { RadioToggle } from "@/components/RadioToggle";
import { Checkbox } from "@/components/ui/checkbox";
import type { CompressSettingsState } from "@/hooks/useCompressSettings";
import type { useDrawer } from "@/hooks/useDrawer";
import { usesQuality } from "@/lib/compressAudio";
import { AUDIO_MODE_OPTIONS, audioLine } from "@/lib/compressLine";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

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

function Hint({ children }: { children: ReactNode }) {
  return <p className="text-2xs text-muted-foreground">{children}</p>;
}

/** The sections of Compress's settings drawer. */
export function CompressSettings({
  settings,
  drawer,
  combineCounts,
  combineError,
}: {
  settings: CompressSettingsState;
  drawer: ReturnType<typeof useDrawer>;
  /** How many of the selected files (or of those in view) combine; null until known. */
  combineCounts: CombineCounts;
  combineError: string | null;
}) {
  const { codec, codecs, crf, setCrf, crfRange, speed, setSpeed, audio, setAudio } = settings;
  const { audioOptions, resolutions, maxResolution, copying } = settings;
  const picked = codecs.find((c) => c.id === codec);
  const tier = getCrfTier(codec, crf);
  return (
    <SettingsColumns>
      <>
        <SettingsSection
          id="codec"
          title="Target codec"
          value={picked?.label ?? codec.toUpperCase()}
          drawer={drawer}
        >
          <Hint>
            Output video format
            {picked?.encoder && (
              <span className="ml-2 font-mono text-3xs">via {picked.encoder}</span>
            )}
          </Hint>
          <RadioToggle
            value={codec}
            onChange={settings.setCodec}
            options={codecs.map((c) => ({ id: c.id, label: c.label, hint: c.description }))}
          />
        </SettingsSection>

        {settings.showSpeed && (
          <SettingsSection
            id="speed"
            title="Encoding speed"
            value={speed.charAt(0).toUpperCase() + speed.slice(1)}
            drawer={drawer}
          >
            <Hint>Slower = smaller file, more time.</Hint>
            <RadioToggle
              value={speed}
              onChange={setSpeed}
              options={[
                { id: "slow", label: "Slow" },
                { id: "medium", label: "Medium" },
                { id: "fast", label: "Fast" },
              ]}
            />
          </SettingsSection>
        )}

        {!copying && (
          <SettingsSection
            id="crf"
            title="Quality (CRF)"
            value={`${crf}, ${tier.label.toLowerCase()}`}
            drawer={drawer}
          >
            <Hint>Lower = better quality, larger file. Each +6 roughly halves the bitrate.</Hint>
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
              onChange={setCrf}
              data-testid="crf-slider"
            />
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>{crfRange.min} — lossless</span>
              <span>{crfRange.max} — smallest</span>
            </div>
          </SettingsSection>
        )}
      </>
      <>
        {!copying && (
          <SettingsSection
            id="resolution"
            title="Max resolution"
            value={resolutions.find((r) => r.id === maxResolution)?.label ?? "Original"}
            drawer={drawer}
          >
            <Hint>
              Downscale sources above this size (short side) — an approximation, not an exact pixel
              match. Quality stays governed by CRF above.
            </Hint>
            <RadioToggle
              value={maxResolution}
              onChange={settings.setMaxResolution}
              options={resolutions.map((r) => ({ id: r.id, label: r.label }))}
            />
          </SettingsSection>
        )}

        {/* Applies to every audio track, each judged on its own. */}
        <SettingsSection id="audio" title="Audio" value={audioLine(settings.audio)} drawer={drawer}>
          <Hint>
            Decided per track, so a file with two languages keeps both. Everything else in the file
            is kept as is.
          </Hint>
          <RadioToggle
            value={audio.mode}
            onChange={(mode) => setAudio({ ...audio, mode })}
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
                  onChange={(quality) => setAudio({ ...audio, quality })}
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
                  onChange={(v) => setAudio({ ...audio, stereo: v === "stereo" })}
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
            onChange={(combine) => setAudio({ ...audio, combine })}
            counts={combineCounts}
            error={combineError}
          />
          <RepairAudio
            checked={audio.repair}
            onChange={(repair) => setAudio({ ...audio, repair })}
          />
        </SettingsSection>

        <div className="rounded-lg border border-border/60 bg-px-elevated px-3 py-3">
          <KeepOriginalsToggle
            checked={settings.keepOriginal}
            onChange={settings.setKeepOriginal}
            hint="Move source to _originals/ before replacing — restore or free space later"
          />
        </div>
      </>
    </SettingsColumns>
  );
}
