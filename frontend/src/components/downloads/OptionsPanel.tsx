import { useState } from "react";
import type { UseFormReturn } from "react-hook-form";
import {
  Bookmark,
  Eraser,
  Folder,
  FolderTree,
  Globe,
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
import { cn } from "@/lib/utils";
import type { DownloadOptions } from "@/lib/schemas/download";
import { Checkbox } from "@/components/ui/checkbox";
import { OptionSection } from "@/components/OptionSection";

export type { DownloadOptions };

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
      {/* Mode */}
      <div className="space-y-1.5">
        <p className="text-3xs font-medium uppercase tracking-wider text-muted-foreground/60">
          Mode
        </p>
        <div className="grid grid-cols-2 gap-1.5">
          {[
            { id: false, label: "Video", Icon: Video },
            { id: true, label: "Audio only", Icon: Music },
          ].map(({ id, label, Icon }) => (
            <button
              key={String(id)}
              type="button"
              onClick={() => handleModeToggle(id)}
              className={cn(
                "flex items-center gap-2 px-3 py-2 rounded border text-sm font-medium transition-colors pointer-coarse:min-h-11",
                opts.audioOnly === id
                  ? "border-primary/60 bg-primary/10 text-foreground"
                  : "border-border/50 bg-background text-muted-foreground hover:border-border hover:text-foreground",
              )}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Quality — only for video */}
      {!opts.audioOnly && (
        <div className="space-y-1.5">
          <p className="text-3xs font-medium uppercase tracking-wider text-muted-foreground/60">
            Quality
          </p>
          <div className="grid grid-cols-3 gap-1">
            {VIDEO_QUALITIES.map((q) => (
              <button
                key={q.id}
                type="button"
                onClick={() => set("quality", q.id)}
                className={cn(
                  "px-2 py-1.5 rounded border text-xs font-medium transition-colors pointer-coarse:min-h-11",
                  opts.quality === q.id
                    ? "border-primary/60 bg-primary/10 text-foreground"
                    : "border-border/50 text-muted-foreground hover:border-border hover:text-foreground",
                )}
              >
                {q.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Codec */}
      <div className="space-y-1.5">
        <p className="text-3xs font-medium uppercase tracking-wider text-muted-foreground/60">
          {opts.audioOnly ? "Format" : "Codec"}
        </p>
        <div className="flex gap-1 flex-wrap">
          {(opts.audioOnly ? AUDIO_CODECS : VIDEO_CODECS.map((c) => c.id)).map((c) => {
            const label = opts.audioOnly
              ? c.toUpperCase()
              : (VIDEO_CODECS.find((v) => v.id === c)?.label ?? c);
            return (
              <button
                key={c}
                type="button"
                onClick={() => set("codec", c)}
                className={cn(
                  "px-2.5 py-1.5 rounded border text-xs font-medium transition-colors pointer-coarse:min-h-11 pointer-coarse:min-w-11",
                  opts.codec === c
                    ? "border-primary/60 bg-primary/10 text-foreground"
                    : "border-border/50 text-muted-foreground hover:border-border hover:text-foreground",
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Parallel fragments */}
      <div className="space-y-1.5">
        <p className="text-3xs font-medium uppercase tracking-wider text-muted-foreground/60">
          Parallel fragments
        </p>
        <div className="flex items-center gap-2">
          <input
            type="number"
            min={1}
            max={64}
            {...register("concurrentFragments", { valueAsNumber: true })}
            className="w-16 h-8 rounded border border-input bg-background px-2 text-xs font-mono focus:outline-hidden focus:ring-1 focus:ring-ring"
          />
          <span className="text-3xs text-muted-foreground/50">
            per-file download connections · 4 default, higher = faster on fragmented sources
            (YouTube)
          </span>
        </div>
      </div>

      {/* Trim */}
      <div className="space-y-1.5">
        <p className="text-3xs font-medium uppercase tracking-wider text-muted-foreground/60">
          Trim
        </p>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-0.5">
            <label className="text-3xs text-muted-foreground/50">Start</label>
            <input
              type="text"
              placeholder="HH:MM:SS"
              {...register("trimStart")}
              className="mt-0.5 w-full h-8 rounded border border-input bg-background px-2 text-xs font-mono focus:outline-hidden focus:ring-1 focus:ring-ring placeholder:text-muted-foreground/30"
            />
          </div>
          <div className="space-y-0.5">
            <label className="text-3xs text-muted-foreground/50">End</label>
            <input
              type="text"
              placeholder="HH:MM:SS"
              {...register("trimEnd")}
              className="mt-0.5 w-full h-8 rounded border border-input bg-background px-2 text-xs font-mono focus:outline-hidden focus:ring-1 focus:ring-ring placeholder:text-muted-foreground/30"
            />
          </div>
        </div>
      </div>

      {/* Output directory */}
      <div className="space-y-1.5">
        <p className="text-3xs font-medium uppercase tracking-wider text-muted-foreground/60">
          Output directory
        </p>
        <div className="flex items-center gap-2 rounded border border-border/50 bg-muted/20 px-3 py-2">
          <Folder className="h-3.5 w-3.5 text-muted-foreground/50 shrink-0" />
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
            className="touch-target text-3xs text-primary/70 hover:text-primary transition-colors shrink-0 underline underline-offset-2"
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

      {/* Subtitles */}
      <div className="space-y-1.5">
        <label className="flex items-center gap-2 cursor-pointer">
          <Checkbox
            checked={opts.downloadSubs}
            onCheckedChange={(c) => set("downloadSubs", c === true)}
          />
          <span className="text-xs text-foreground flex items-center gap-1.5">
            <Subtitles className="h-3.5 w-3.5 text-muted-foreground/60" />
            Download subtitles
          </span>
        </label>
        {opts.downloadSubs && (
          <input
            type="text"
            placeholder="Languages (e.g. en,fr)"
            {...register("subLangs")}
            className="w-full h-8 rounded border border-input bg-background px-2 text-xs font-mono focus:outline-hidden focus:ring-1 focus:ring-ring placeholder:text-muted-foreground/30"
          />
        )}
      </div>

      {/* Group by uploader — nest each file under an uploader/ subfolder */}
      <div className="space-y-1.5">
        <label className="flex items-center gap-2 cursor-pointer">
          <Checkbox
            checked={opts.groupByUploader}
            onCheckedChange={(c) => set("groupByUploader", c === true)}
          />
          <span className="text-xs text-foreground flex items-center gap-1.5">
            <FolderTree className="h-3.5 w-3.5 text-muted-foreground/60" />
            Group by uploader
          </span>
        </label>
      </div>

      {/* Tags and chapter markers written into the file — on unless unticked */}
      <div className="space-y-1.5">
        <label className="flex items-start gap-2 cursor-pointer">
          <Checkbox
            className="mt-0.5"
            checked={opts.embedMetadata}
            onCheckedChange={(c) => set("embedMetadata", c === true)}
          />
          <span className="space-y-0.5">
            <span className="text-xs text-foreground flex items-center gap-1.5">
              <Tag className="h-3.5 w-3.5 text-muted-foreground/60" />
              Embed metadata
            </span>
            <span className="block text-3xs text-muted-foreground/60">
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
              <Bookmark className="h-3.5 w-3.5 text-muted-foreground/60" />
              Embed chapters
            </span>
            <span className="block text-3xs text-muted-foreground/60">
              Writes chapter markers into the file so players can jump between them.
            </span>
          </span>
        </label>
      </div>

      {/* Stream whose pieces are dressed up as images — off unless the user turns it on */}
      <div className="space-y-1.5">
        <label className="flex items-start gap-2 cursor-pointer">
          <Checkbox
            className="mt-0.5"
            checked={opts.unmaskSegments}
            onCheckedChange={(c) => set("unmaskSegments", c === true)}
          />
          <span className="space-y-0.5">
            <span className="text-xs text-foreground flex items-center gap-1.5">
              <Eraser className="h-3.5 w-3.5 text-muted-foreground/60" />
              Fix disguised segments
            </span>
            <span className="block text-3xs text-muted-foreground/60">
              For a stream address (ending in .m3u8) whose pieces are dressed up as images, which
              leaves glitches in the audio.
            </span>
          </span>
        </label>
      </div>

      <OptionSection title="Advanced">
        {/* Impersonate */}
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
                <Globe className="h-3.5 w-3.5 text-muted-foreground/60" />
                Impersonate browser
              </span>
            </label>
            {opts.impersonate && (
              <Select value={opts.impersonate} onValueChange={(v) => set("impersonate", v)}>
                <SelectTrigger className="h-8 w-full text-xs">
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

        {/* Anti-throttle */}
        <div className="space-y-1.5">
          <p className="text-3xs font-medium uppercase tracking-wider text-muted-foreground/60">
            Anti-throttle
          </p>
          <div className="flex gap-1">
            {(
              [
                ["none", "None"],
                ["site", "Site"],
                ["url", "URL"],
                ["custom", "Custom"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => set("refererMode", id)}
                className={cn(
                  "flex-1 px-2 py-1 rounded border text-2xs font-medium transition-colors pointer-coarse:min-h-11",
                  opts.refererMode === id
                    ? "border-primary/60 bg-primary/10 text-foreground"
                    : "border-border/50 text-muted-foreground hover:border-border hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          {opts.refererMode === "custom" && (
            <input
              type="text"
              placeholder="Referer header to send (e.g. https://example.com)"
              {...register("referer")}
              className="w-full h-8 rounded border border-input bg-background px-2 text-xs font-mono focus:outline-hidden focus:ring-1 focus:ring-ring placeholder:text-muted-foreground/30"
            />
          )}
          <div className="flex gap-2">
            <input
              type="text"
              inputMode="decimal"
              placeholder="Reconnect if slower than…"
              title="Re-connect to a fresh stream if the download speed drops below this"
              {...register("throttledRateValue")}
              className="w-full h-8 rounded border border-input bg-background px-2 text-xs font-mono focus:outline-hidden focus:ring-1 focus:ring-ring placeholder:text-muted-foreground/30"
            />
            <Select
              value={watch("throttledRateUnit")}
              onValueChange={(v) =>
                setValue("throttledRateUnit", v as DownloadOptions["throttledRateUnit"], {
                  shouldDirty: true,
                })
              }
            >
              <SelectTrigger className="h-8 w-20 shrink-0 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="K">KB/s</SelectItem>
                <SelectItem value="M">MB/s</SelectItem>
                <SelectItem value="G">GB/s</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <p className="text-3xs text-muted-foreground/50">
            For sites (mainly YouTube) that stream fine but throttle the download partway. Try
            Referer + cookies first.
          </p>
        </div>

        {/* Extra args */}
        <div className="space-y-1.5">
          <p className="text-3xs font-medium uppercase tracking-wider text-muted-foreground/40">
            Extra yt-dlp args
          </p>
          <textarea
            rows={3}
            placeholder="--no-playlist --write-thumbnail"
            {...register("extraArgs")}
            className="w-full rounded border border-border/40 bg-transparent px-2 py-1.5 text-xs font-mono text-muted-foreground/70 focus:outline-hidden focus:ring-1 focus:ring-ring placeholder:text-muted-foreground/20 resize-none"
          />
        </div>
      </OptionSection>
    </div>
  );
}
