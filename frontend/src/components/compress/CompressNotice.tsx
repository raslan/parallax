import type { CompressSettingsState } from "@/hooks/useCompressSettings";
import type { VideoFile } from "@/types/file";

/** What is worth knowing about the selection before compressing it, with a one-click fix. */
export function CompressNotice({
  settings,
  selectedFiles,
  onLeaveOut,
}: {
  settings: CompressSettingsState;
  selectedFiles: VideoFile[];
  onLeaveOut: (ids: ReadonlySet<number>) => void;
}) {
  const { codec, codecs, copying, nothingToDo } = settings;
  if (nothingToDo) return "Video and audio are both set to copy";
  const already = copying ? [] : selectedFiles.filter((f) => f.codec_name?.toLowerCase() === codec);
  if (already.length === 0 || already.length === selectedFiles.length) return null;
  const one = already.length === 1;
  const label = codecs.find((c) => c.id === codec)?.label ?? codec.toUpperCase();
  return (
    <>
      {already.length.toLocaleString()} {one ? "is" : "are"} already {label}.{" "}
      <button
        type="button"
        onClick={() => onLeaveOut(new Set(already.map((f) => f.id)))}
        className="touch-target font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
      >
        Leave {one ? "it" : "them"} out
      </button>
    </>
  );
}
