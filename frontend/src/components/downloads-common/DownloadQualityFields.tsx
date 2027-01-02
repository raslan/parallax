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

type QualityForm = UseFormReturn<QualityFieldValues>;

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

function useFields(form: QualityForm) {
  const opts = useWatch({ control: form.control });
  const set = <K extends keyof QualityFieldValues>(key: K, value: QualityFieldValues[K]) =>
    form.setValue(key, value as never, { shouldDirty: true });
  return { opts, set };
}

export function QualityCodecFields({
  form,
  audioOnly = false,
}: {
  form: QualityForm;
  audioOnly?: boolean;
}) {
  const { opts, set } = useFields(form);
  const codecLabel = audioOnly ? "Format" : "Codec";
  return (
    <>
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
    </>
  );
}

export function SubtitleFields({ form }: { form: QualityForm }) {
  const { opts, set } = useFields(form);
  return (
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
          {...form.register("subLangs")}
          className="h-8 px-2 text-xs font-mono"
        />
      )}
      <p className="text-xs text-muted-foreground">
        Only the ones the creator added, never automatic or translated ones.
      </p>
    </div>
  );
}

export function ImpersonateField({
  form,
  impersonateTargets,
}: {
  form: QualityForm;
  impersonateTargets: string[];
}) {
  const { opts, set } = useFields(form);
  if (impersonateTargets.length === 0) return null;
  return (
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
  );
}

export function EmbedFields({ form }: { form: QualityForm }) {
  const { opts, set } = useFields(form);
  return (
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
  );
}

export function DownloadQualityFields({
  form,
  impersonateTargets,
}: {
  form: QualityForm;
  impersonateTargets: string[];
}) {
  return (
    <div className="space-y-4">
      <QualityCodecFields form={form} />
      <SubtitleFields form={form} />
      <ImpersonateField form={form} impersonateTargets={impersonateTargets} />
      <EmbedFields form={form} />
    </div>
  );
}
