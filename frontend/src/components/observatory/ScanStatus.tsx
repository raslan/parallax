import { Link } from "react-router";
import { TriangleAlert } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { formatRelative, parseServerDate } from "@/lib/format";
import { SETTINGS_PATH } from "@/lib/observatoryRoutes";
import type { ObsRoot } from "@/types/observatory";
import { ObButton } from "./ObButton";

/**
 * What the last scan has to warn about, and nothing otherwise. The warnings only add to the page:
 * the library below keeps showing what the last scan found. Rescan and progress are the header's.
 */
export function ScanStatus({
  root,
}: {
  root: Pick<ObsRoot, "lastScanAt" | "lastScanStatus" | "scanActive">;
}) {
  const { lastScanAt, lastScanStatus, scanActive } = root;
  if (scanActive) return null;
  if (lastScanStatus === "unavailable") {
    return (
      <Alert>
        <TriangleAlert className="h-4 w-4" />
        <div>
          Observatory can't reach your folder right now. Showing what it knew from the last scan
          {lastScanAt ? ` (last updated ${formatRelative(parseServerDate(lastScanAt))})` : ""}.
        </div>
      </Alert>
    );
  }
  if (lastScanStatus === "root_changed") {
    return (
      <Alert>
        <TriangleAlert className="h-4 w-4" />
        <div className="flex items-center justify-between gap-3 max-md:flex-col max-md:items-start">
          <span>The folder changed. Remove this library and add the folder again to rescan.</span>
          <ObButton asChild size="sm" variant="outline" className="shrink-0">
            <Link to={SETTINGS_PATH}>Manage libraries</Link>
          </ObButton>
        </div>
      </Alert>
    );
  }
  return null;
}
