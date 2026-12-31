import { SettingsColumns } from "@/components/drawer/SettingsColumns";
import { SettingsSection } from "@/components/drawer/SettingsSection";
import { KeepOriginalsToggle } from "@/components/KeepOriginalsToggle";
import { LabeledSlider } from "@/components/LabeledSlider";
import { RadioToggle } from "@/components/RadioToggle";
import type { AudioCompressSettingsState } from "@/hooks/useAudioCompressSettings";
import type { useDrawer } from "@/hooks/useDrawer";
import { cn } from "@/lib/utils";
import type { AudioCodec } from "@/types/audio";

// Tier colours run worst → best (higher bitrate = better, opposite of CRF).
const TIER_COLORS = ["text-orange-400", "text-yellow-400", "text-green-400", "text-emerald-400"];
function getBitrateTier(
  codec: AudioCodec | undefined,
  bitrate: number,
): { label: string; color: string } {
  if (!codec || codec.tiers.length === 0) return { label: "", color: "text-muted-foreground" };
  let idx = codec.tiers.findIndex((t) => bitrate <= t.max_kbps);
  if (idx === -1) idx = codec.tiers.length - 1;
  return {
    label: codec.tiers[idx]!.label,
    color: TIER_COLORS[Math.min(idx, TIER_COLORS.length - 1)]!,
  };
}

/** The sections of Audio Compress's options drawer. */
export function AudioCompressOptions({
  settings,
  drawer,
}: {
  settings: AudioCompressSettingsState;
  drawer: ReturnType<typeof useDrawer>;
}) {
  const { codecs, codec, bitrate, setBitrate, m4a, setM4a } = settings;
  const picked = codecs.find((c) => c.id === codec);
  const tier = getBitrateTier(picked, bitrate);
  return (
    <SettingsColumns>
      <>
        <SettingsSection
          id="codec"
          title="Target codec"
          value={picked?.label ?? codec.toUpperCase()}
          drawer={drawer}
        >
          <p className="text-2xs text-muted-foreground">
            Output audio format
            {picked && (
              <span className="ml-2 font-mono text-3xs">
                via {picked.encoder} · {codec === "opus" && m4a ? ".m4a" : picked.ext}
              </span>
            )}
          </p>
          <RadioToggle value={codec} onChange={settings.setCodec} options={codecs} />
        </SettingsSection>

        {codec === "opus" && (
          <SettingsSection
            id="filetype"
            title="File type"
            value={m4a ? ".m4a" : ".opus"}
            drawer={drawer}
          >
            <p className="text-2xs text-muted-foreground">
              The same audio either way. Files already at the target are skipped: Toolbox can
              repackage those without re-encoding.
            </p>
            <RadioToggle
              value={m4a ? "m4a" : "opus"}
              onChange={(v) => setM4a(v === "m4a")}
              options={[
                { id: "opus", label: ".opus" },
                { id: "m4a", label: ".m4a", hint: "iPhone and iPad can seek in it" },
              ]}
            />
          </SettingsSection>
        )}
      </>
      <>
        <SettingsSection
          id="bitrate"
          title="Bitrate"
          value={`${bitrate} kbps${tier.label ? `, ${tier.label.toLowerCase()}` : ""}`}
          drawer={drawer}
        >
          <p className="text-2xs text-muted-foreground">
            Higher = better quality, larger file. Output is never up-converted past the source.
          </p>
          <div className="flex items-baseline gap-2">
            <span className="font-mono text-2xl font-light tabular-nums text-foreground">
              {bitrate}
            </span>
            <span className="text-sm text-muted-foreground">kbps</span>
            {tier.label && (
              <span className={cn("text-sm font-medium", tier.color)}>({tier.label})</span>
            )}
          </div>
          <LabeledSlider
            label="Bitrate"
            min={picked?.bitrate_min ?? 32}
            max={picked?.bitrate_max ?? 320}
            step={8}
            value={bitrate}
            onChange={setBitrate}
            data-testid="bitrate-slider"
          />
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>{picked?.bitrate_min ?? 32}k</span>
            <span>{picked?.bitrate_max ?? 320}k</span>
          </div>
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
