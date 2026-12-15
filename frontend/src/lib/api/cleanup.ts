import { req } from "./client";

export const cleanupApi = {
  deleteCleanupFiles: (id: number, file_ids: number[]) =>
    req<void>(`/libraries/${id}/cleanup`, { method: "DELETE", body: JSON.stringify({ file_ids }) }),
};
