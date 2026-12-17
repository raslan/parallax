import { useWatch, type UseFormReturn } from "react-hook-form";
import { Bookmark, Globe, Subtitles, Tag } from "lucide-react";
import { ChoiceGroup } from "@/components/ChoiceGroup";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { DownloadOptions } from "@/lib/schemas/download";

export type QualityFieldValues = Pick<
  DownloadOptions,
  | "quality"
  | "codec"
  | "downloadSubs"
  | "subLangs"
  | "impersonate"
  | "embedMetadata"
  | "embedChapters"
>;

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

const LABEL = "text-3xs font-medium uppercase tracking-wider text-muted-foreground";

export function DownloadQualityFields({
  form,
  impersonateTargets,
  audioOnly = false,
}: {
  form: UseFormReturn<QualityFieldValues>;
  impersonateTargets: string[];
  audioOnly?: boolean;
}) {
  const { register, setValue, control } = form;
  const opts = useWatch({ control });
  const set = <K extends keyof QualityFieldValues>(key: K, value: QualityFieldValues[K]) =>
    setValue(key, value as never, { shouldDirty: true });
  const codecLabel = audioOnly ? "Format" : "Codec";

  return (
    <div className="space-y-4">
      {!audioOnly && (
        <div className="space-y-1.5">
          <p className={LABEL}>Quality</p>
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
        <p className={LABEL}>{codecLabel}</p>
        <ChoiceGroup
          label={codecLabel}
          value={opts.codec}
          onChange={(v) => set("codec", v)}
          options={
            audioOnly
              ? AUDIO_CODECS.map((c) => ({ value: c, label: c.toUpperCase() }))
              : VIDEO_CODECS.map((c) => ({ value: c.id, label: c.label }))
          }
        />
      </div>

      <div className="space-y-1.5">
        <label className="flex items-center gap-2 cursor-pointer">
          <Checkbox
            checked={!!opts.downloadSubs}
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
        <label className="flex items-start gap-2 cursor-pointer">
          <Checkbox
            className="mt-0.5"
            checked={!!opts.embedMetadata}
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
            checked={!!opts.embedChapters}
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
    </div>
  );
}
