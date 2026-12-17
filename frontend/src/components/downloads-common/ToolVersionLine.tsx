import type { ReactNode } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NewVersionBadge } from "./NewVersionBadge";

/** A download page's tool version and its updater, under the page description. */
export function ToolVersionLine({
  label,
  updating,
  newVersion,
  onUpdate,
  updateTitle,
  children,
}: {
  /** The tool and its version, or null while unknown. */
  label: string | null;
  updating: boolean;
  newVersion: boolean;
  onUpdate: () => void;
  updateTitle: string;
  children?: ReactNode;
}) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 *:whitespace-nowrap pointer-coarse:*:min-h-11">
      {label && (
        <span className="text-xs text-foreground/80 pointer-coarse:content-center">
          Using <span className="font-mono">{label}</span>
        </span>
      )}
      <Button
        variant="outline"
        size="sm"
        onClick={onUpdate}
        disabled={updating}
        className="h-7 gap-1.5 px-2.5 text-xs pointer-coarse:h-11"
        title={updateTitle}
      >
        {updating ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : (
          <RefreshCw className="h-3 w-3" />
        )}
        Update
      </Button>
      {newVersion && <NewVersionBadge />}
      {children}
    </div>
  );
}
