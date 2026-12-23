import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { languageLabel } from "@/lib/audioTracks";
import type { SpliceAudioTrack } from "@/types/splice";

/** Untagged reads as English here: the pick names one track, so the word cannot choose wrongly. */
function labels(tracks: SpliceAudioTrack[]): string[] {
  const names = tracks.map((t) => {
    const name = t.language ? languageLabel(t.language) : "English (untagged)";
    return t.title ? `${name} “${t.title}”` : name;
  });
  return names.map((name, i) => {
    if (names.filter((n) => n === name).length === 1) return name;
    return `${name} ${names.slice(0, i + 1).filter((n) => n === name).length}`;
  });
}

export function MergeAudioPick({
  filename,
  tracks,
  value,
  onPick,
}: {
  filename: string;
  tracks: SpliceAudioTrack[];
  value: number | null;
  onPick: (ordinal: number) => void;
}) {
  if (tracks.length === 1) {
    return <span className="text-xs text-muted-foreground">(one track)</span>;
  }
  if (tracks.length === 0) return null;
  const names = labels(tracks);
  return (
    <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
      Audio
      <Select value={value === null ? "" : String(value)} onValueChange={(v) => onPick(Number(v))}>
        <SelectTrigger
          aria-label={`Audio track of ${filename}`}
          className="h-7 w-auto max-w-full min-w-0 gap-1 text-xs text-foreground pointer-coarse:h-11"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {tracks.map((t, i) => (
            <SelectItem key={t.ordinal} value={String(t.ordinal)}>
              {names[i]}
              {t.default ? " ★" : ""}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </span>
  );
}
