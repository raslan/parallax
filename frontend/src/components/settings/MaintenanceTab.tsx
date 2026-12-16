import { DeprecationsCard } from "./maintenance/DeprecationsCard";
import { DownloadLeftoversCard } from "./maintenance/DownloadLeftoversCard";
import { KeptBackupsCard } from "./maintenance/KeptBackupsCard";

/** Tasks that tidy the server on demand. Each lists first and deletes only what you confirm. */
export function MaintenanceTab() {
  return (
    <div className="space-y-4">
      <DownloadLeftoversCard />
      <KeptBackupsCard />
      <DeprecationsCard />
    </div>
  );
}
