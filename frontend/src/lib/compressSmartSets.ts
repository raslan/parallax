import type { CompressSettingsState } from "@/hooks/useCompressSettings";
import { COPY_VIDEO, exceedsMaxResolution, totalsOf } from "@/lib/compressFile";
import type { VideoFile } from "@/types/file";

/** Compress's quick selections among `files`, each with its count, size and estimate. */
export function compressSmartSets(
  files: VideoFile[],
  settings: Pick<CompressSettingsState, "codecs" | "resolutions" | "maxResolution" | "enc">,
) {
  const { codecs, resolutions, maxResolution, enc } = settings;
  const { codec, maxShortSide } = enc;
  const set = (id: string, label: string, hint: string, pick: (f: VideoFile) => boolean) => {
    const picked = files.filter(pick);
    const totals = totalsOf(picked, enc);
    return {
      id,
      label,
      hint,
      ids: picked.map((f) => f.id),
      count: totals.count,
      bytes: totals.size,
      estBytes: totals.estimated,
    };
  };
  const codecLabel = codecs.find((c) => c.id === codec)?.label ?? codec.toUpperCase();
  const capLabel = resolutions.find((r) => r.id === maxResolution)?.label ?? maxResolution;
  return [
    ...(codec === COPY_VIDEO.id
      ? []
      : [
          set(
            "codec",
            `not ${codecLabel}`,
            `Files not already encoded as ${codecLabel}`,
            (f) => f.codec_name?.toLowerCase() !== codec,
          ),
        ]),
    ...(maxShortSide != null
      ? [
          set("res", `above ${capLabel}`, `Files larger than ${capLabel}`, (f) =>
            exceedsMaxResolution(f, maxShortSide),
          ),
        ]
      : []),
    set("big", "over 1 GB", "Files larger than 1 GB", (f) => f.size > 1024 ** 3),
  ];
}

/** The picked files that have the chosen codec already, unless that is all of them. */
export function alreadyEncoded(
  picked: VideoFile[],
  { codec, codecs, copying }: Pick<CompressSettingsState, "codec" | "codecs" | "copying">,
) {
  if (copying) return null;
  const ids = new Set(picked.filter((f) => f.codec_name?.toLowerCase() === codec).map((f) => f.id));
  if (ids.size === 0 || ids.size === picked.length) return null;
  const label = codecs.find((c) => c.id === codec)?.label ?? codec.toUpperCase();
  const what = label.replace(/ \(.*/, "");
  const why =
    ids.size === 1
      ? `1 of these is already ${what}. Compressing it again costs quality and may save little.`
      : `${ids.size.toLocaleString()} of these are already ${what}. Compressing them again costs quality and may save little.`;
  return { ids, count: ids.size, what, why };
}
