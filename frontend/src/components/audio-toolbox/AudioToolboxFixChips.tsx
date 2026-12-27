import { Plus, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/IconButton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { UnitInput } from "@/components/UnitInput";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { AudioChannelOp } from "@/lib/api/audioToolbox";

export type AudioFixKey = "trim" | "channel" | "normalize" | "repair" | "m4a";

export type AudioFixValues = {
  trimStart: number;
  trimEnd: number;
  channelOp: AudioChannelOp;
};

const FIX_LABEL: Record<AudioFixKey, string> = {
  trim: "Trim",
  channel: "Channel fix",
  normalize: "Normalize loudness",
  repair: "Repair audio",
  m4a: "Repackage to M4A",
};

const FIX_ORDER: AudioFixKey[] = ["trim", "channel", "normalize", "repair", "m4a"];

const CHANNEL_OPTIONS: { value: AudioChannelOp; label: string }[] = [
  { value: "mono", label: "Force mono" },
  { value: "downmix_stereo", label: "Downmix to stereo" },
  { value: "left_to_both", label: "Left channel to both" },
  { value: "right_to_both", label: "Right channel to both" },
];

// One-line value summary shown on an active chip (null = no editable value).
function chipSummary(key: AudioFixKey, v: AudioFixValues): string | null {
  switch (key) {
    case "trim":
      return `${v.trimStart}s start · ${v.trimEnd}s end`;
    case "channel":
      return CHANNEL_OPTIONS.find((o) => o.value === v.channelOp)?.label ?? v.channelOp;
    default:
      return null;
  }
}

function FixEditor({
  fixKey,
  values,
  onChange,
}: {
  fixKey: AudioFixKey;
  values: AudioFixValues;
  onChange: (patch: Partial<AudioFixValues>) => void;
}) {
  if (fixKey === "trim") {
    return (
      <div className="space-y-3">
        <p className="text-2xs text-muted-foreground">Cut seconds off the start and/or end.</p>
        <div className="flex items-center gap-4">
          <label className="flex items-center gap-2 text-sm">
            Start
            <UnitInput
              min={0}
              step={0.5}
              value={values.trimStart}
              onChange={(e) => onChange({ trimStart: Math.max(0, Number(e.target.value)) })}
              unit="sec"
              className="w-28"
            />
          </label>
          <label className="flex items-center gap-2 text-sm">
            End
            <UnitInput
              min={0}
              step={0.5}
              value={values.trimEnd}
              onChange={(e) => onChange({ trimEnd: Math.max(0, Number(e.target.value)) })}
              unit="sec"
              className="w-28"
            />
          </label>
        </div>
      </div>
    );
  }
  if (fixKey === "channel") {
    return (
      <div className="space-y-3">
        <p className="text-2xs text-muted-foreground">
          Remap channels — fix one-ear audio or collapse to mono.
        </p>
        <Select
          value={values.channelOp}
          onValueChange={(v) => onChange({ channelOp: v as AudioChannelOp })}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {CHANNEL_OPTIONS.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    );
  }
  if (fixKey === "repair") {
    return (
      <p className="text-2xs text-muted-foreground">
        For files that stop or skip partway through. Unreadable parts of the audio are replaced with
        silence. Uncompressed audio (WAV, AIFF) and MP2 cannot be repaired and are left unchanged.
        No settings.
      </p>
    );
  }
  if (fixKey === "m4a") {
    return (
      <p className="text-2xs text-muted-foreground">
        Move Opus audio from .opus or .ogg into an .m4a file, without re-encoding, so iPhone and
        iPad can seek in it. Other files are left unchanged. No settings.
      </p>
    );
  }
  return (
    <p className="text-2xs text-muted-foreground">
      Even out loudness to EBU R128 (two-pass). No settings.
    </p>
  );
}

/**
 * Compact chip row for Audio Toolbox: one chip per active fix, a menu to add
 * the rest, a popover editor per chip. No AND/OR — the fixes just stack into
 * one job pass. A fix can't be added twice. Mirrors `toolbox/ToolboxFixChips`.
 */
export function AudioToolboxFixChips({
  active,
  values,
  onAdd,
  onRemove,
  onChange,
}: {
  active: Set<AudioFixKey>;
  values: AudioFixValues;
  onAdd: (key: AudioFixKey) => void;
  onRemove: (key: AudioFixKey) => void;
  onChange: (patch: Partial<AudioFixValues>) => void;
}) {
  const inactive = FIX_ORDER.filter((k) => !active.has(k));

  return (
    <div className="flex flex-wrap items-center gap-2">
      {FIX_ORDER.filter((k) => active.has(k)).map((key) => {
        const summary = chipSummary(key, values);
        return (
          <div
            key={key}
            className="flex items-stretch overflow-hidden rounded-md border border-primary/40 text-sm"
          >
            <Popover>
              <PopoverTrigger asChild>
                <button className="flex items-center gap-2 px-3 py-1.5 hover:bg-primary/5 transition-colors pointer-coarse:min-h-11">
                  <span className="font-medium">{FIX_LABEL[key]}</span>
                  {summary && (
                    <span className="font-mono text-xs text-muted-foreground">{summary}</span>
                  )}
                </button>
              </PopoverTrigger>
              <PopoverContent
                align="start"
                collisionPadding={16}
                className="w-88 max-w-[calc(100vw-2rem)] p-3"
              >
                <p className="mb-3 text-sm font-semibold">{FIX_LABEL[key]}</p>
                <FixEditor fixKey={key} values={values} onChange={onChange} />
              </PopoverContent>
            </Popover>
            <IconButton
              label={`Remove ${FIX_LABEL[key]}`}
              onClick={() => onRemove(key)}
              className="flex w-8 items-center justify-center border-l border-primary/40 text-muted-foreground hover:bg-destructive/20 hover:text-destructive pointer-coarse:w-11"
            >
              <X className="h-3.5 w-3.5" />
            </IconButton>
          </div>
        );
      })}

      {inactive.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" size="sm" className="pointer-coarse:h-11">
              <Plus className="h-3.5 w-3.5" />
              Add fix
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="w-56 max-h-(--radix-dropdown-menu-content-available-height) overflow-y-auto"
          >
            {inactive.map((key) => (
              <DropdownMenuItem
                key={key}
                onSelect={() => onAdd(key)}
                className="pointer-coarse:min-h-11"
              >
                {FIX_LABEL[key]}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
