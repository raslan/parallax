import type { ReactNode } from "react";
import { Loader2, RefreshCw } from "lucide-react";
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
        <span className="text-3xs text-muted-foreground font-mono pointer-coarse:content-center">
          {label}
        </span>
      )}
      <button
        onClick={onUpdate}
        disabled={updating}
        className="text-xs text-muted-foreground hover:text-primary transition-colors flex items-center gap-1"
        title={updateTitle}
      >
        {updating ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : (
          <RefreshCw className="h-3 w-3" />
        )}
        Update
      </button>
      {newVersion && <NewVersionBadge />}
      {children}
    </div>
  );
}
