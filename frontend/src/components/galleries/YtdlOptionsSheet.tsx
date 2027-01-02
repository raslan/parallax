import type { ReactNode } from "react";
import type { UseFormReturn } from "react-hook-form";
import { Globe, Music, Subtitles, Video } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Sheet, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { PanelSheetContent } from "@/components/PanelSheetContent";
import { ChoiceGroup } from "@/components/ChoiceGroup";
import { OptionSection } from "@/components/OptionSection";
import type { GalleryOptions } from "@/lib/schemas/gallery";
import { VIDEO_CODECS, VIDEO_QUALITIES } from "@/lib/galleryYtdl";

const AUDIO_CODECS = ["mp3", "m4a", "opus"];
const REFERER_MODES = [
  { id: "none", label: "None" },
  { id: "site", label: "Site" },
  { id: "url", label: "Video URL" },
  { id: "custom", label: "Custom" },
] as const;

const Caption = ({ children }: { children: ReactNode }) => (
  <p className="text-3xs font-medium uppercase tracking-wider text-muted-foreground">{children}</p>
);

const inputCls = "h-8 px-2 text-xs font-mono";

/**
 * yt-dlp options for the ytdl backend (YouTube channels / playlists / shorts etc.), mirroring the
 * Downloads page's panel. Non-modal right Sheet so the gallery flow stays interactive.
 * Props-in/callbacks-out over the page's persisted options form.
 */
export function YtdlOptionsSheet({
  open,
  onOpenChange,
  form,
  impersonateTargets,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  form: UseFormReturn<GalleryOptions>;
  impersonateTargets: string[];
}) {
  const { register, setValue, watch } = form;
  const o = watch();
  const set = <K extends keyof GalleryOptions>(k: K, v: GalleryOptions[K]) =>
    setValue(k, v as never, { shouldDirty: true });

  const setAudioOnly = (audioOnly: boolean) => {
    set("ytAudioOnly", audioOnly);
    set("ytCodec", audioOnly ? "mp3" : "auto"); // sensible default per mode
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange} modal={false}>
      <PanelSheetContent
        overlay={false}
        onInteractOutside={() => onOpenChange(false)}
        className="w-md max-w-[92vw] gap-4 bg-card"
      >
        <SheetHeader>
          <SheetTitle>YouTube options</SheetTitle>
          <SheetDescription>
            yt-dlp settings for YouTube and other yt-dlp-handled URLs. Applies to new fetches;
            regular galleries ignore these.
          </SheetDescription>
        </SheetHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Caption>Mode</Caption>
            <ChoiceGroup
              label="Mode"
              value={o.ytAudioOnly}
              onChange={setAudioOnly}
              className="grid grid-cols-2 gap-1.5"
              itemClassName="min-h-9 justify-start text-sm"
              options={[
                {
                  value: false,
                  label: (
                    <>
                      <Video className="h-3.5 w-3.5" />
                      Video
                    </>
                  ),
                },
                {
                  value: true,
                  label: (
                    <>
                      <Music className="h-3.5 w-3.5" />
                      Audio only
                    </>
                  ),
                },
              ]}
            />
          </div>

          {/* Quality — video only */}
          {!o.ytAudioOnly && (
            <div className="space-y-1.5">
              <Caption>Quality</Caption>
              <ChoiceGroup
                label="Quality"
                value={o.ytQuality}
                onChange={(v) => set("ytQuality", v)}
                className="grid grid-cols-4"
                options={VIDEO_QUALITIES.map((q) => ({ value: q.id, label: q.label }))}
              />
              <p className="text-3xs text-muted-foreground">
                Caps the shorter side, so 1080p is 1920×1080 and a vertical video is 1080×1920.
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <Caption>{o.ytAudioOnly ? "Format" : "Codec"}</Caption>
            <ChoiceGroup
              label={o.ytAudioOnly ? "Format" : "Codec"}
              value={o.ytCodec}
              onChange={(v) => set("ytCodec", v)}
              options={
                o.ytAudioOnly
                  ? AUDIO_CODECS.map((c) => ({ value: c, label: c.toUpperCase() }))
                  : VIDEO_CODECS.map((c) => ({ value: c.id, label: c.label }))
              }
            />
          </div>

          <div className="space-y-1.5">
            <Caption>Parallel fragments</Caption>
            <div className="flex items-center gap-2">
              <Input
                type="number"
                aria-label="Parallel fragments"
                min={1}
                max={64}
                {...register("ytConcurrentFragments", { valueAsNumber: true })}
                className={`${inputCls} w-16`}
              />
              <span className="text-3xs text-muted-foreground">
                per-file download connections · 4 default, higher = faster on fragmented sources
                (YouTube)
              </span>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="flex items-center gap-2 cursor-pointer">
              <Checkbox
                checked={o.ytDownloadSubs}
                onCheckedChange={(c) => set("ytDownloadSubs", c === true)}
              />
              <span className="text-xs text-foreground flex items-center gap-1.5">
                <Subtitles className="h-3.5 w-3.5 text-muted-foreground" />
                Download subtitles
              </span>
            </label>
            {o.ytDownloadSubs && (
              <Input
                type="text"
                aria-label="Subtitle languages"
                placeholder="Languages (e.g. en,fr)"
                {...register("ytSubLangs")}
                className={inputCls}
              />
            )}
            <p className="text-xs text-muted-foreground">
              Only the ones the creator added, never automatic or translated ones.
            </p>
          </div>

          {/* Impersonation — targets come from the installed yt-dlp (needs curl_cffi), loaded
              a moment after the page, so the control appears once they arrive. A saved value
              keeps the control visible so it can still be switched off. */}
          {(impersonateTargets.length > 0 || !!o.ytImpersonate) && (
            <div className="space-y-1.5">
              <label className="flex items-center gap-2 cursor-pointer">
                <Checkbox
                  checked={!!o.ytImpersonate}
                  onCheckedChange={(c) =>
                    set("ytImpersonate", c === true ? (impersonateTargets[0] ?? "") : "")
                  }
                />
                <span className="text-xs text-foreground flex items-center gap-1.5">
                  <Globe className="h-3.5 w-3.5 text-muted-foreground" />
                  Impersonate browser
                </span>
              </label>
              {o.ytImpersonate && (
                <Select value={o.ytImpersonate} onValueChange={(v) => set("ytImpersonate", v)}>
                  <SelectTrigger aria-label="Browser to impersonate" className="h-8 w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(impersonateTargets.includes(o.ytImpersonate)
                      ? impersonateTargets
                      : [o.ytImpersonate, ...impersonateTargets]
                    ).map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          )}

          <OptionSection title="Advanced">
            <div className="space-y-1.5">
              <Caption>Referer</Caption>
              <ChoiceGroup
                label="Referer"
                value={o.ytRefererMode}
                onChange={(v) => set("ytRefererMode", v)}
                className="grid grid-cols-4"
                options={REFERER_MODES.map((m) => ({ value: m.id, label: m.label }))}
              />
              {o.ytRefererMode === "custom" && (
                <Input
                  type="text"
                  aria-label="Referer"
                  placeholder="https://example.com/"
                  {...register("ytReferer")}
                  className={inputCls}
                />
              )}
            </div>

            <div className="space-y-1.5">
              <Caption>Re-extract if slower than</Caption>
              <div className="flex gap-2">
                <Input
                  type="text"
                  aria-label="Re-extract if slower than"
                  inputMode="decimal"
                  placeholder="off"
                  {...register("ytThrottledRateValue")}
                  className={inputCls}
                />
                <Select
                  value={o.ytThrottledRateUnit}
                  onValueChange={(v) =>
                    set("ytThrottledRateUnit", v as GalleryOptions["ytThrottledRateUnit"])
                  }
                >
                  <SelectTrigger aria-label="Speed unit" className="h-8 w-22 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(["K", "M", "G"] as const).map((u) => (
                      <SelectItem key={u} value={u}>
                        {u}B/s
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="pt-2 border-t border-border/30 space-y-1.5">
              <Caption>Extra yt-dlp args</Caption>
              <Textarea
                rows={3}
                aria-label="Extra yt-dlp args"
                placeholder="--sleep-interval 2 --no-mtime"
                {...register("ytExtraArgs")}
                className="px-2 py-1.5 text-xs font-mono resize-none"
              />
            </div>
          </OptionSection>
        </div>
      </PanelSheetContent>
    </Sheet>
  );
}
