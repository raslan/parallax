import { Loader2 } from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import type { useDetectLanguage } from "@/hooks/useDetectLanguage";
import { getErrorMessage } from "@/lib/api/client";

const SETTINGS = "/settings?tab=ai";
const BUTTON = "h-8 text-xs pointer-coarse:h-11";

export function DetectLanguage({
  detection,
  nothingKept,
}: {
  detection: ReturnType<typeof useDetectLanguage>;
  nothingKept: boolean;
}) {
  const { model, checking, running, progress, error, run } = detection;

  if (model && !model.installed) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t py-2">
        <Button asChild size="sm" variant="outline" className={BUTTON}>
          <Link to={SETTINGS}>Detect language</Link>
        </Button>
        <span className="text-xs text-muted-foreground">
          Needs a {Math.round(model.size_bytes / 1024 ** 2)} MB model ·{" "}
          <Link to={SETTINGS} className="text-primary underline">
            Settings → AI Models
          </Link>
        </span>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t py-2">
      <Button
        size="sm"
        variant="outline"
        className={BUTTON}
        disabled={checking || running || nothingKept}
        onClick={run}
      >
        {running && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
        Detect language
      </Button>
      {running && progress.total > 0 && (
        <span role="status" className="text-xs text-muted-foreground tabular-nums">
          Heard {progress.done} of {progress.total}
        </span>
      )}
      {error && (
        <span role="alert" className="min-w-0 text-xs text-red-400 wrap-anywhere">
          {getErrorMessage(error, "The language could not be detected")}
        </span>
      )}
    </div>
  );
}
