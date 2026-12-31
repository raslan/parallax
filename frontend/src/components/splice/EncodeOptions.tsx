import type { CompressCodec } from "@/types/compress";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { LabeledSlider } from "@/components/LabeledSlider";
import { Switch } from "@/components/ui/switch";

const SPEEDS = ["slow", "medium", "fast"];

/** How to encode, asked only when the files cannot be copied as they are. */
export function EncodeOptions({
  codecs,
  codec,
  onCodecChange,
  crf,
  onCrfChange,
  speed,
  onSpeedChange,
  forceCpu,
  onForceCpuChange,
}: {
  codecs: CompressCodec[];
  codec: string;
  onCodecChange: (v: string) => void;
  crf: number;
  onCrfChange: (v: number) => void;
  speed: string;
  onSpeedChange: (v: string) => void;
  forceCpu: boolean;
  onForceCpuChange: (v: boolean) => void;
}) {
  const codecInfo = codecs.find((c) => c.id === codec);
  return (
    <div className="space-y-3">
      <Separator />
      <div className="space-y-1.5">
        <Label htmlFor="splice-codec">Codec</Label>
        <Select value={codec} onValueChange={onCodecChange}>
          <SelectTrigger id="splice-codec">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(codecs.length > 0 ? codecs : [{ id: codec, label: codec }]).map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium leading-none">Quality (CRF) — {crf}</p>
        <LabeledSlider
          label="Quality (CRF)"
          min={codecInfo?.crf_min ?? 18}
          max={codecInfo?.crf_max ?? 35}
          step={1}
          value={crf}
          onChange={onCrfChange}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="splice-speed">Speed</Label>
        <Select value={speed} onValueChange={onSpeedChange}>
          <SelectTrigger id="splice-speed">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SPEEDS.map((s) => (
              <SelectItem key={s} value={s}>
                {s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex items-center justify-between">
        <Label htmlFor="splice-cpu">Encode on CPU</Label>
        <Switch
          id="splice-cpu"
          checked={forceCpu}
          onCheckedChange={onForceCpuChange}
          className="touch-target"
        />
      </div>
      <p className="text-xs text-muted-foreground">
        Output matches the starred file&apos;s size and frame rate; the others are scaled with black
        bars. Use the CPU switch if your GPU encoder isn&apos;t working.
      </p>
    </div>
  );
}
