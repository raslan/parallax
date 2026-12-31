import { useId } from "react";
import { SettingsColumns } from "@/components/drawer/SettingsColumns";
import { SettingsSection } from "@/components/drawer/SettingsSection";
import { KeepOriginalsToggle } from "@/components/KeepOriginalsToggle";
import { LabeledSlider } from "@/components/LabeledSlider";
import { RadioToggle } from "@/components/RadioToggle";
import { Switch } from "@/components/ui/switch";
import type { useDrawer } from "@/hooks/useDrawer";
import type { ImageCompressSettingsState } from "@/hooks/useImageCompressSettings";
import { FORMAT_LABEL } from "@/lib/imageCompress";
import type { ImageCompressFormat } from "@/types/imageCompress";

const FORMAT_HINT: Partial<Record<ImageCompressFormat, string>> = {
  webp: "Always lossy at the chosen quality, even from a PNG",
  png: "Lossless, so only size and metadata change",
};

/** The sections of Image Compress's options drawer. */
export function ImageCompressOptions({
  settings,
  drawer,
}: {
  settings: ImageCompressSettingsState;
  drawer: ReturnType<typeof useDrawer>;
}) {
  const { format, quality, resolutions, maxResolution, strip } = settings;
  const stripId = useId();
  return (
    <SettingsColumns>
      <>
        <SettingsSection id="format" title="Format" value={FORMAT_LABEL[format]} drawer={drawer}>
          <p className="text-2xs text-muted-foreground">
            HEIC, HEIF and AVIF are never written. With Same format they are saved as JPEG.
          </p>
          <RadioToggle
            value={format}
            onChange={settings.setFormat}
            options={(Object.keys(FORMAT_LABEL) as ImageCompressFormat[]).map((id) => ({
              id,
              label: FORMAT_LABEL[id],
              hint: FORMAT_HINT[id],
            }))}
          />
        </SettingsSection>

        {settings.lossy && (
          <SettingsSection id="quality" title="Quality" value={`${quality}`} drawer={drawer}>
            <p className="text-2xs text-muted-foreground">
              Lower = smaller file, more visible loss.
            </p>
            <span className="font-mono text-2xl font-light tabular-nums text-foreground">
              {quality}
            </span>
            <LabeledSlider
              label="Quality"
              min={1}
              max={100}
              step={1}
              value={quality}
              onChange={settings.setQuality}
              data-testid="quality-slider"
            />
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>1 smallest</span>
              <span>100 best</span>
            </div>
          </SettingsSection>
        )}
      </>
      <>
        <SettingsSection
          id="resolution"
          title="Max resolution"
          value={resolutions.find((r) => r.id === maxResolution)?.label ?? "Original"}
          drawer={drawer}
        >
          <p className="text-2xs text-muted-foreground">
            Shrink images whose short side is above this. Smaller images are left alone.
          </p>
          <RadioToggle
            value={maxResolution}
            onChange={settings.setMaxResolution}
            options={resolutions.map((r) => ({ id: r.id, label: r.label }))}
          />
        </SettingsSection>

        <div className="space-y-2 rounded-lg border border-border/60 bg-px-elevated px-3 py-3">
          <div className="flex items-center gap-3">
            <Switch
              id={stripId}
              checked={strip}
              onCheckedChange={settings.setStrip}
              className="touch-target"
            />
            <label htmlFor={stripId} className="cursor-pointer select-none text-sm">
              Strip metadata
            </label>
          </div>
          <p className="text-2xs text-muted-foreground">
            Removes EXIF and GPS. The colour profile is kept.
          </p>
        </div>

        <div className="rounded-lg border border-border/60 bg-px-elevated px-3 py-3">
          <KeepOriginalsToggle
            checked={settings.keepOriginal}
            onChange={settings.setKeepOriginal}
            hint="The original goes to _originals/. Restore it from Originals to put it back in place of the new file"
          />
        </div>
      </>
    </SettingsColumns>
  );
}
