import { useId, useState } from "react";
import { Link } from "react-router";
import { SettingsColumns } from "@/components/drawer/SettingsColumns";
import { SettingsSection } from "@/components/drawer/SettingsSection";
import { RadioToggle } from "@/components/RadioToggle";
import { Switch } from "@/components/ui/switch";
import { UnitInput } from "@/components/UnitInput";
import type { useDrawer } from "@/hooks/useDrawer";
import type { UpscaleSettingsState } from "@/hooks/useUpscaleSettings";
import {
  PRESCALE_MIN,
  PRESCALE_PRESETS,
  clampPrescale,
  formatScale,
  outputDims,
  overallScale,
  speedLabel,
} from "@/lib/upscale";
import type { UpscaleResizeMode, UpscaleScale } from "@/types/upscale";

const SCALES: UpscaleScale[] = [1, 2, 4];

const ORIGINALS = [
  {
    id: "keep",
    label: "Keep both",
    line: "The upscaled copy is saved next to each original, which is not changed",
  },
  {
    id: "replace",
    label: "Replace",
    line: "The copy takes the original's place; the original goes to _originals/ and can be restored",
  },
  {
    id: "overwrite",
    label: "Overwrite",
    line: "The copy takes the original's place; the original is permanently deleted",
  },
] as const;

/** The sections of Upscale's options drawer. */
export function UpscaleOptions({
  settings,
  drawer,
  sampleDims,
}: {
  settings: UpscaleSettingsState;
  drawer: ReturnType<typeof useDrawer>;
  /** Source dimensions of the largest selected image, for the output-size line. */
  sampleDims: { w: number; h: number } | null;
}) {
  const { tiers, tier, current, scale, resizeMode, prescaling, native, prescale } = settings;
  const { forceCpu, originals, setPrescale } = settings;
  // Text being typed in the percentage box; null = show the committed value.
  const [draft, setDraft] = useState<string | null>(null);
  const cpuId = useId();
  const out = sampleDims
    ? prescaling
      ? outputDims(sampleDims.w, sampleDims.h, native, prescale)
      : outputDims(sampleDims.w, sampleDims.h, scale)
    : null;
  const chosen = ORIGINALS.find((o) => o.id === originals)!;

  // Typing "5" on the way to "50" must not be pushed up as a (too small) percentage: only a valid
  // value is committed while typing, and blur clamps whatever is left.
  const typePercent = (text: string) => {
    setDraft(text);
    const n = Number(text);
    if (text.trim() !== "" && Number.isInteger(n) && n >= PRESCALE_MIN && n <= 100) {
      setPrescale(n);
    }
  };
  const commitPercent = () => {
    if (draft === null) return;
    setPrescale(clampPrescale(draft.trim() === "" ? prescale : Number(draft)));
    setDraft(null);
  };

  const gpuNote = forceCpu
    ? "Using the CPU only"
    : settings.gpuAvailable
      ? "GPU detected — it will be used automatically"
      : "CPU only — no compatible GPU found";

  return (
    <SettingsColumns>
      <>
        <SettingsSection
          id="quality"
          title="Quality"
          value={current?.label ?? tier}
          drawer={drawer}
        >
          <p className="text-2xs text-muted-foreground">{current?.hint ?? ""}</p>
          <RadioToggle
            value={tier}
            onChange={settings.pickTier}
            options={tiers.map((t) => ({
              id: t.id,
              label: t.label,
              detail: speedLabel(t.speed),
              hint: t.hint,
            }))}
          />
        </SettingsSection>

        <SettingsSection
          id="resize"
          title="Resize method"
          value={settings.sizeLabel}
          drawer={drawer}
        >
          <p className="text-2xs text-muted-foreground">
            {prescaling
              ? `Resizes the image to this percentage first, then the model rebuilds detail at ${native}×. Good for large but blurry images; a smaller percentage is faster but invents more.`
              : "Makes the copy this much bigger than the original."}
          </p>
          <RadioToggle<UpscaleResizeMode>
            value={resizeMode}
            onChange={settings.setResizeMode}
            options={[
              { id: "size", label: "Output size" },
              { id: "prescale", label: "Pre-scale" },
            ]}
          />
          {prescaling ? (
            <div className="flex flex-wrap items-center gap-3">
              <RadioToggle
                value={
                  (PRESCALE_PRESETS as readonly number[]).includes(prescale) ? String(prescale) : ""
                }
                onChange={(v) => {
                  setDraft(null);
                  setPrescale(Number(v));
                }}
                options={PRESCALE_PRESETS.map((p) => ({ id: String(p), label: `${p}%` }))}
              />
              <UnitInput
                unit="%"
                aria-label="Pre-scale percentage"
                min={PRESCALE_MIN}
                max={100}
                step={1}
                value={draft ?? String(prescale)}
                onChange={(e) => typePercent(e.target.value)}
                onBlur={commitPercent}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitPercent();
                }}
                className="w-24"
              />
            </div>
          ) : (
            <RadioToggle
              value={String(scale)}
              onChange={(v) => settings.setScale(Number(v) as UpscaleScale)}
              options={SCALES.map((s) => {
                const available = current?.scales.includes(s) ?? false;
                return {
                  id: String(s),
                  label: `${s}×`,
                  disabled: !available,
                  detail: available ? undefined : "needs a 4× model",
                  hint:
                    s === 1
                      ? "Shrinking the result back to the original size mostly hides what the model added. Use Pre-scale for a same-size, sharper copy."
                      : undefined,
                };
              })}
            />
          )}
          {out && (
            <p className="text-xs text-muted-foreground">
              Largest selected image becomes{" "}
              <span className="font-mono tabular-nums text-foreground">
                {out.w} × {out.h}
              </span>
              {prescaling && sampleDims && (
                <span className="text-muted-foreground">
                  {` (${formatScale(overallScale(native, prescale))} the original)`}
                </span>
              )}
            </p>
          )}
        </SettingsSection>
      </>
      <>
        <div className="space-y-2 rounded-lg border border-border/60 bg-px-elevated px-3 py-3">
          <div className="flex items-center gap-3">
            <Switch
              id={cpuId}
              checked={forceCpu}
              onCheckedChange={settings.setForceCpu}
              className="touch-target"
            />
            <label htmlFor={cpuId} className="cursor-pointer select-none text-sm">
              Use CPU only
            </label>
          </div>
          <p className="text-2xs text-muted-foreground">{gpuNote}</p>
        </div>

        <SettingsSection id="originals" title="Originals" value={chosen.label} drawer={drawer}>
          <RadioToggle
            value={originals}
            onChange={settings.setOriginals}
            options={ORIGINALS.map(({ id, label }) => ({ id, label }))}
          />
          <p className="text-2xs leading-tight text-muted-foreground">{chosen.line}</p>
        </SettingsSection>

        <p className="text-2xs text-muted-foreground">
          <Link
            to="/settings?tab=credits"
            className="underline underline-offset-2 hover:text-foreground"
          >
            Models by Philip Hofmann (Phhofm), CC BY 4.0
          </Link>
        </p>
      </>
    </SettingsColumns>
  );
}
