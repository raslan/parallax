import { useState } from "react";
import type { UseFormReturn } from "react-hook-form";
import {
  Bookmark,
  Eraser,
  Folder,
  FolderTree,
  Globe,
  Info,
  Music,
  Subtitles,
  Tag,
  Video,
} from "lucide-react";
import { DirPicker } from "@/components/DirPicker";
import { TapHint } from "@/components/TapHint";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ChoiceGroup } from "@/components/ChoiceGroup";
import type { DownloadOptions } from "@/lib/schemas/download";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { OptionSection } from "@/components/OptionSection";

export type { DownloadOptions };

const TRIM_HINT =
  "A trimmed video is re-encoded to the most compatible format, which may lose a little quality.";

const VIDEO_QUALITIES = [
  { id: "best", label: "Best" },
  { id: "2160", label: "4K" },
  { id: "1080", label: "1080p" },
  { id: "720", label: "720p" },
  { id: "480", label: "480p" },
  { id: "360", label: "360p" },
];

const VIDEO_CODECS = [
  { id: "auto", label: "Auto" },
  { id: "h264", label: "H.264" },
  { id: "hevc", label: "H.265" },
  { id: "av1", label: "AV1" },
  { id: "vp9", label: "VP9" },
];

const AUDIO_CODECS = ["mp3", "m4a", "opus"];

export function OptionsPanel({
  form,
  impersonateTargets,
}: {
  form: UseFormReturn<DownloadOptions>;
  impersonateTargets: string[];
}) {
  const [showDirPicker, setShowDirPicker] = useState(false);
  const { register, setValue, watch } = form;
  const opts = watch();
  const set = <K extends keyof DownloadOptions>(key: K, value: DownloadOptions[K]) =>
    setValue(key, value as never, { shouldDirty: true });

  const handleModeToggle = (audioOnly: boolean) => {
    set("audioOnly", audioOnly);
    set("codec", audioOnly ? "mp3" : "auto"); // sensible default per mode
  };

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <p className="text-3xs font-medium uppercase tracking-wider text-muted-foreground">Mode</p>
        <ChoiceGroup
          label="Mode"
          value={opts.audioOnly}
          onChange={handleModeToggle}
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

      {/* Quality — only for video */}
      {!opts.audioOnly && (
        <div className="space-y-1.5">
          <p className="text-3xs font-medium uppercase tracking-wider text-muted-foreground">
            Quality
          </p>
          <ChoiceGroup
            label="Quality"
            value={opts.quality}
            onChange={(v) => set("quality", v)}
            className="grid grid-cols-3"
            options={VIDEO_QUALITIES.map((q) => ({ value: q.id, label: q.label }))}
          />
        </div>
      )}

      <div className="space-y-1.5">
        <p className="text-3xs font-medium uppercase tracking-wider text-muted-foreground">
          {opts.audioOnly ? "Format" : "Codec"}
        </p>
        <ChoiceGroup
          label={opts.audioOnly ? "Format" : "Codec"}
          value={opts.codec}
          onChange={(v) => set("codec", v)}
          options={
            opts.audioOnly
              ? AUDIO_CODECS.map((c) => ({ value: c, label: c.toUpperCase() }))
              : VIDEO_CODECS.map((c) => ({ value: c.id, label: c.label }))
          }
        />
      </div>

      <div className="space-y-1.5">
        <p className="text-3xs font-medium uppercase tracking-wider text-muted-foreground">
          Parallel fragments
        </p>
        <div className="flex items-center gap-2">
          <Input
            type="number"
            aria-label="Parallel fragments"
            min={1}
            max={64}
            {...register("concurrentFragments", { valueAsNumber: true })}
            className="w-16 h-8 px-2 text-xs font-mono"
          />
          <span className="text-3xs text-muted-foreground">
            per-file download connections · 4 default, higher = faster on fragmented sources
            (YouTube)
          </span>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center gap-1">
          <p className="text-3xs font-medium uppercase tracking-wider text-muted-foreground">
            Trim
          </p>
          <TapHint content={TRIM_HINT} tooltip={{ side: "top", className: "max-w-[220px]" }}>
            <button
              type="button"
              aria-label="About trimming"
              className="touch-target text-muted-foreground hover:text-foreground"
            >
              <Info className="h-3.5 w-3.5" />
            </button>
          </TapHint>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-0.5">
            <Label htmlFor="download-trim-start" className="text-3xs text-muted-foreground">
              Start
            </Label>
            <Input
              id="download-trim-start"
              type="text"
              placeholder="HH:MM:SS"
              {...register("trimStart")}
              className="mt-0.5 h-8 px-2 text-xs font-mono"
            />
          </div>
          <div className="space-y-0.5">
            <Label htmlFor="download-trim-end" className="text-3xs text-muted-foreground">
              End
            </Label>
            <Input
              id="download-trim-end"
              type="text"
              placeholder="HH:MM:SS"
              {...register("trimEnd")}
              className="mt-0.5 h-8 px-2 text-xs font-mono"
            />
          </div>
        </div>
      </div>

      <div className="space-y-1.5">
        <p className="text-3xs font-medium uppercase tracking-wider text-muted-foreground">
          Output directory
        </p>
        <div className="flex items-center gap-2 rounded border border-border/50 bg-muted/20 px-3 py-2">
          <Folder className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
          <TapHint content={opts.outputDir}>
            <span
              className="text-xs font-mono text-muted-foreground truncate flex-1"
              title={opts.outputDir}
            >
              {opts.outputDir || "Default"}
            </span>
          </TapHint>
          <button
            type="button"
            onClick={() => setShowDirPicker(!showDirPicker)}
            className="touch-target text-3xs text-primary hover:text-primary/80 transition-colors shrink-0 underline underline-offset-2"
          >
            Change
          </button>
        </div>
        {showDirPicker && (
          <div className="rounded border border-border/50 bg-background p-3">
            <DirPicker
              onSelect={(p) => {
                set("outputDir", p);
                setShowDirPicker(false);
              }}
              onClose={() => setShowDirPicker(false)}
            />
          </div>
        )}
      </div>

      <div className="space-y-1.5">
        <label className="flex items-center gap-2 cursor-pointer">
          <Checkbox
            checked={opts.downloadSubs}
            onCheckedChange={(c) => set("downloadSubs", c === true)}
          />
          <span className="text-xs text-foreground flex items-center gap-1.5">
            <Subtitles className="h-3.5 w-3.5 text-muted-foreground" />
            Download subtitles
          </span>
        </label>
        {opts.downloadSubs && (
          <Input
            type="text"
            aria-label="Subtitle languages"
            placeholder="Languages (e.g. en,fr)"
            {...register("subLangs")}
            className="h-8 px-2 text-xs font-mono"
          />
        )}
      </div>

      <div className="space-y-1.5">
        <label className="flex items-center gap-2 cursor-pointer">
          <Checkbox
            checked={opts.groupByUploader}
            onCheckedChange={(c) => set("groupByUploader", c === true)}
          />
          <span className="text-xs text-foreground flex items-center gap-1.5">
            <FolderTree className="h-3.5 w-3.5 text-muted-foreground" />
            Group by uploader
          </span>
        </label>
      </div>

      <div className="space-y-1.5">
        <label className="flex items-start gap-2 cursor-pointer">
          <Checkbox
            className="mt-0.5"
            checked={opts.embedMetadata}
            onCheckedChange={(c) => set("embedMetadata", c === true)}
          />
          <span className="space-y-0.5">
            <span className="text-xs text-foreground flex items-center gap-1.5">
              <Tag className="h-3.5 w-3.5 text-muted-foreground" />
              Embed metadata
            </span>
            <span className="block text-3xs text-muted-foreground">
              Writes the title, uploader, date and description into the file. Untick if a download
              fails or you do not want the source details kept in the file.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-2 cursor-pointer">
          <Checkbox
            className="mt-0.5"
            checked={opts.embedChapters}
            onCheckedChange={(c) => set("embedChapters", c === true)}
          />
          <span className="space-y-0.5">
            <span className="text-xs text-foreground flex items-center gap-1.5">
              <Bookmark className="h-3.5 w-3.5 text-muted-foreground" />
              Embed chapters
            </span>
            <span className="block text-3xs text-muted-foreground">
              Writes chapter markers into the file so players can jump between them.
            </span>
          </span>
        </label>
      </div>

      <div className="space-y-1.5">
        <label className="flex items-start gap-2 cursor-pointer">
          <Checkbox
            className="mt-0.5"
            checked={opts.unmaskSegments}
            onCheckedChange={(c) => set("unmaskSegments", c === true)}
          />
          <span className="space-y-0.5">
            <span className="text-xs text-foreground flex items-center gap-1.5">
              <Eraser className="h-3.5 w-3.5 text-muted-foreground" />
              Fix disguised segments
            </span>
            <span className="block text-3xs text-muted-foreground">
              For a stream address (ending in .m3u8) whose pieces are dressed up as images, which
              leaves glitches in the audio.
            </span>
          </span>
        </label>
      </div>

      <OptionSection title="Advanced">
        {impersonateTargets.length > 0 && (
          <div className="space-y-1.5">
            <label className="flex items-center gap-2 cursor-pointer">
              <Checkbox
                checked={!!opts.impersonate}
                onCheckedChange={(c) =>
                  set("impersonate", c === true ? (impersonateTargets[0] ?? "") : "")
                }
              />
              <span className="text-xs text-foreground flex items-center gap-1.5">
                <Globe className="h-3.5 w-3.5 text-muted-foreground" />
                Impersonate browser
              </span>
            </label>
            {opts.impersonate && (
              <Select value={opts.impersonate} onValueChange={(v) => set("impersonate", v)}>
                <SelectTrigger aria-label="Browser to impersonate" className="h-8 w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {impersonateTargets.map((t) => (
                    <SelectItem key={t} value={t}>
                      {t}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        )}

        <div className="space-y-1.5">
          <p className="text-3xs font-medium uppercase tracking-wider text-muted-foreground">
            Anti-throttle
          </p>
          <ChoiceGroup
            label="Anti-throttle"
            value={opts.refererMode}
            onChange={(v) => set("refererMode", v)}
            className="grid grid-cols-4"
            options={[
              { value: "none", label: "None" },
              { value: "site", label: "Site" },
              { value: "url", label: "URL" },
              { value: "custom", label: "Custom" },
            ]}
          />
          {opts.refererMode === "custom" && (
            <Input
              type="text"
              aria-label="Referer"
              placeholder="Referer header to send (e.g. https://example.com)"
              {...register("referer")}
              className="h-8 px-2 text-xs font-mono"
            />
          )}
          <div className="flex gap-2">
            <Input
              type="text"
              aria-label="Reconnect if slower than"
              inputMode="decimal"
              placeholder="Reconnect if slower than…"
              title="Re-connect to a fresh stream if the download speed drops below this"
              {...register("throttledRateValue")}
              className="h-8 px-2 text-xs font-mono"
            />
            <Select
              value={watch("throttledRateUnit")}
              onValueChange={(v) =>
                setValue("throttledRateUnit", v as DownloadOptions["throttledRateUnit"], {
                  shouldDirty: true,
                })
              }
            >
              <SelectTrigger aria-label="Speed unit" className="h-8 w-20 shrink-0 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="K">KB/s</SelectItem>
                <SelectItem value="M">MB/s</SelectItem>
                <SelectItem value="G">GB/s</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <p className="text-3xs text-muted-foreground">
            For sites (mainly YouTube) that stream fine but throttle the download partway. Try
            Referer + cookies first.
          </p>
        </div>

        <div className="space-y-1.5">
          <p className="text-3xs font-medium uppercase tracking-wider text-muted-foreground">
            Extra yt-dlp args
          </p>
          <Textarea
            rows={3}
            aria-label="Extra yt-dlp args"
            placeholder="--no-playlist --write-thumbnail"
            {...register("extraArgs")}
            className="px-2 py-1.5 text-xs font-mono resize-none"
          />
        </div>
      </OptionSection>
    </div>
  );
}
