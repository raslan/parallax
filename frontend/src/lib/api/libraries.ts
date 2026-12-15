import { req } from "./client";
import type { Library } from "@/types/library";

export const librariesApi = {
  getLibraries: () => req<Library[]>("/libraries"),
  scanLibrary: (id: number, full = false) =>
    req<{ message: string }>(`/libraries/${id}/scan${full ? "?full=true" : ""}`, {
      method: "POST",
    }),
};
