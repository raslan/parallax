import { RefreshCw, Settings } from "lucide-react";
import { PageTitle } from "@/components/PageTitle";
import { Button } from "@/components/ui/button";
import type { Show } from "@/types/shows";

export function ShowHeader({
  show,
  syncing,
  syncDisabled,
  onSync,
  onSettings,
}: {
  show: Show;
  syncing: boolean;
  syncDisabled: boolean;
  onSync: () => void;
  onSettings: () => void;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 max-sm:basis-full">
        <PageTitle>
          <span className="wrap-anywhere">{show.name}</span>
        </PageTitle>
        <p className="mt-1 text-sm text-muted-foreground">
          Episodes are filed into season folders as new videos appear.
        </p>
        <p className="mt-1 break-all font-mono text-xs text-muted-foreground">{show.folder}</p>
      </div>
      <div className="flex gap-2 max-sm:w-full">
        <Button variant="outline" onClick={onSettings} className="pointer-coarse:h-11">
          <Settings className="mr-2 h-4 w-4" />
          Settings
        </Button>
        <Button
          onClick={onSync}
          disabled={syncDisabled}
          className="pointer-coarse:h-11 max-sm:flex-1"
        >
          <RefreshCw className="mr-2 h-4 w-4" />
          {syncing ? "Syncing…" : "Sync"}
        </Button>
      </div>
    </div>
  );
}
