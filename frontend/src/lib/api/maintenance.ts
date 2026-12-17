import { req } from "./client";
import type {
  DeprecatedList,
  LeftoverList,
  LeftoverResult,
  OrphanBackupList,
  OrphanDeleteResult,
} from "@/types/maintenance";

export const maintenanceApi = {
  downloadLeftovers: () => req<LeftoverList>("/maintenance/download-leftovers"),
  deleteDownloadLeftovers: (paths: string[]) =>
    req<LeftoverResult>("/maintenance/download-leftovers/delete", {
      method: "POST",
      body: JSON.stringify({ paths }),
    }),
  orphanBackups: () => req<OrphanBackupList>("/maintenance/orphan-backups"),
  deleteOrphanBackups: (ids: number[]) =>
    req<OrphanDeleteResult>("/maintenance/orphan-backups/delete", {
      method: "POST",
      body: JSON.stringify({ ids }),
    }),
  deprecations: () => req<DeprecatedList>("/maintenance/deprecations"),
  deleteDeprecations: (ids: string[]) =>
    req<LeftoverResult>("/maintenance/deprecations/delete", {
      method: "POST",
      body: JSON.stringify({ ids }),
    }),
};
