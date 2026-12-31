import { useState } from "react";
import { DiskFolderPicker } from "@/components/folder-picker/DiskFolderPicker";
import { TapHint } from "@/components/TapHint";
import type { CompressCodec } from "@/types/compress";
import type { SplicePreflight } from "@/types/splice";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { formatSize } from "@/lib/format";
import { EncodeOptions } from "./EncodeOptions";
import { PreflightError } from "./PreflightError";

export function OptionsStep({
  preflight,
  preflightError,
  codecs,
  outputName,
  onOutputNameChange,
  chapters,
  onChaptersChange,
  codec,
  onCodecChange,
  crf,
  onCrfChange,
  speed,
  onSpeedChange,
  forceCpu,
  onForceCpuChange,
  outputDir,
  onOutputDirChange,
  keepSubtitles,
  onKeepSubtitlesChange,
}: {
  preflight: SplicePreflight | undefined;
  preflightError: string | null;
  codecs: CompressCodec[];
  outputName: string;
  onOutputNameChange: (v: string) => void;
  chapters: boolean;
  onChaptersChange: (v: boolean) => void;
  codec: string;
  onCodecChange: (v: string) => void;
  crf: number;
  onCrfChange: (v: number) => void;
  speed: string;
  onSpeedChange: (v: string) => void;
  forceCpu: boolean;
  onForceCpuChange: (v: boolean) => void;
  /** The folder the user chose; null is the default. */
  outputDir: string | null;
  onOutputDirChange: (path: string | null) => void;
  keepSubtitles: boolean;
  onKeepSubtitlesChange: (v: boolean) => void;
}) {
  const [picking, setPicking] = useState(false);
  const reencode = preflight?.verdict === "reencode";
  const lowDisk = !!preflight && preflight.free_bytes < preflight.total_size * 1.1;

  return (
    <>
      <PreflightError
        error={preflightError}
        outputDir={outputDir}
        onOutputDirChange={onOutputDirChange}
      />

      {preflight && !preflightError && (
        <div className="space-y-1.5">
          <p className="text-sm font-medium leading-none">Output folder</p>
          {picking ? (
            <DiskFolderPicker
              initialPath={preflight.output_dir}
              root={preflight.library_root}
              onSelect={(path) => {
                onOutputDirChange(path);
                setPicking(false);
              }}
              onClose={() => setPicking(false)}
            />
          ) : (
            <div className="flex items-center gap-2">
              <TapHint content={preflight.output_dir}>
                <span
                  className="min-w-0 flex-1 truncate font-mono text-sm text-muted-foreground"
                  title={preflight.output_dir}
                >
                  {preflight.output_dir}
                </span>
              </TapHint>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setPicking(true)}
                className="pointer-coarse:h-11"
              >
                Change
              </Button>
            </div>
          )}
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="splice-name">Output name</Label>
        <div className="flex items-center gap-2">
          <Input
            id="splice-name"
            value={outputName}
            onChange={(e) => onOutputNameChange(e.target.value)}
          />
          <span className="shrink-0 text-sm text-muted-foreground">
            {preflight?.output_ext ?? ""}
          </span>
        </div>
        {preflight?.name_conflict && (
          <p className="text-xs text-red-400">
            {outputName}
            {preflight.output_ext} already exists in the output folder
          </p>
        )}
      </div>

      {reencode && (
        <EncodeOptions
          codecs={codecs}
          codec={codec}
          onCodecChange={onCodecChange}
          crf={crf}
          onCrfChange={onCrfChange}
          speed={speed}
          onSpeedChange={onSpeedChange}
          forceCpu={forceCpu}
          onForceCpuChange={onForceCpuChange}
        />
      )}

      <div className="flex items-center justify-between">
        <Label htmlFor="splice-chapters">One chapter per file</Label>
        <Switch
          id="splice-chapters"
          checked={chapters}
          onCheckedChange={onChaptersChange}
          className="touch-target"
        />
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label htmlFor="splice-subtitles">Keep subtitles</Label>
          <Switch
            id="splice-subtitles"
            checked={keepSubtitles}
            onCheckedChange={onKeepSubtitlesChange}
            className="touch-target"
          />
        </div>
        {keepSubtitles &&
          preflight?.subtitle_notes?.map((note) => (
            <p key={note} className="text-xs text-orange-400">
              {note}
            </p>
          ))}
      </div>

      {lowDisk && (
        <Alert variant="destructive">
          <AlertTitle>Low disk space</AlertTitle>
          <AlertDescription>
            Only {formatSize(preflight.free_bytes)} free in the output folder.
          </AlertDescription>
        </Alert>
      )}
    </>
  );
}
