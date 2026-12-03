import { useEffect, useRef, useState } from "react";
import { AlertCircle, Download, Loader2, Trash2 } from "lucide-react";
import type { SubtitlePack } from "@/types/subtitlePack";
import { Button } from "@/components/ui/button";
import { ProgressBar } from "@/components/ProgressBar";
import { formatSize } from "@/lib/format";
import { useJobPoll } from "@/hooks/useJobPoll";
import { errorDetail } from "@/lib/api/client";

export interface PackActions {
  install: (id: string) => Promise<{ job_id: number }>;
  remove: (id: string) => Promise<void>;
  /** Only for things the user picks one of globally (speech models): makes this one the one in use. */
  activate?: (id: string) => Promise<unknown>;
}

/**
 * One row of Settings → Subtitles → Language packs or Speech-to-text models: size, status,
 * Install / Remove, credit. `noun` is what it is called in the aria labels, `blurb` what it does.
 */
export function LanguagePackCard({
  pack,
  onChange,
  actions,
  noun = "language pack",
  blurb,
}: {
  pack: SubtitlePack;
  onChange: () => void;
  actions: PackActions;
  noun?: string;
  blurb: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const poll = useJobPoll({
    onTerminal: (job) => {
      setBusy(false);
      if (job.status === "failed") setError(job.error ?? "Install failed");
      onChange();
    },
  });

  // Pick an install that is already running back up after a reload or navigation.
  const resumedFor = useRef<number | null>(null);
  useEffect(() => {
    if (pack.installing_job_id != null && resumedFor.current !== pack.installing_job_id) {
      resumedFor.current = pack.installing_job_id;
      setBusy(true);
      poll.start(pack.installing_job_id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pack.installing_job_id]);

  const install = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await actions.install(pack.lang);
      poll.start(res.job_id);
    } catch (e) {
      setError(errorDetail(e, "Could not start the install"));
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await actions.remove(pack.lang);
      onChange();
    } catch (e) {
      setError(errorDetail(e, "Could not remove the pack"));
    } finally {
      setBusy(false);
    }
  };

  const use = async () => {
    if (!actions.activate) return;
    setBusy(true);
    setError(null);
    try {
      await actions.activate(pack.lang);
      onChange();
    } catch (e) {
      setError(errorDetail(e, "Could not switch to this model"));
    } finally {
      setBusy(false);
    }
  };

  const installing = busy && poll.jobId != null;

  return (
    <div className="rounded-lg border border-border p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium">{pack.name}</span>
            <span className="text-3xs text-muted-foreground font-mono">
              {formatSize(pack.installed ? pack.installed_bytes : pack.size_bytes)}
            </span>
            {pack.installed && (
              <span className="text-3xs font-semibold px-1.5 py-0.5 rounded bg-primary text-primary-foreground">
                Installed
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            {blurb} {pack.model}. From{" "}
            <a
              href={pack.upstream_url}
              target="_blank"
              rel="noreferrer"
              className="text-primary underline"
            >
              {pack.upstream_url.replace("https://huggingface.co/", "")}
            </a>
            , licence{" "}
            <a
              href={pack.licence_url}
              target="_blank"
              rel="noreferrer"
              className="text-primary underline"
            >
              {pack.licence}
            </a>
            .
          </p>
          {installing && (
            <div className="mt-2 space-y-1">
              <div className="flex justify-end text-2xs text-muted-foreground">
                {Math.round(poll.progress)}%
              </div>
              <ProgressBar value={poll.progress} label={`${pack.name} download progress`} />
            </div>
          )}
          {error && (
            <p className="text-xs text-destructive mt-1 flex items-center gap-1">
              <AlertCircle className="h-3 w-3 shrink-0" />
              {error}
            </p>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {!pack.installed && !installing && (
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs gap-1 pointer-coarse:h-11"
              onClick={install}
              disabled={busy}
            >
              <Download className="h-3 w-3" />
              Install
            </Button>
          )}
          {installing && <Loader2 className="h-4 w-4 animate-spin text-primary" />}
          {pack.installed && actions.activate && !pack.active && (
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs pointer-coarse:h-11 pointer-coarse:min-w-11"
              onClick={use}
              disabled={busy}
              aria-label={`Use the ${pack.name} ${noun}`}
            >
              Use
            </Button>
          )}
          {pack.installed && actions.activate && pack.active && (
            <span className="text-3xs text-muted-foreground">In use</span>
          )}
          {pack.installed && (
            <Button
              size="sm"
              variant="ghost"
              className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive pointer-coarse:h-11 pointer-coarse:w-11"
              onClick={remove}
              disabled={busy}
              aria-label={`Remove the ${pack.name} ${noun}`}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
