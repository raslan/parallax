import { req } from "./client";
import type { Library } from "@/types/library";

export const librariesApi = {
  getLibraries: () => req<Library[]>("/libraries"),
  scanLibrary: (id: number) =>
    req<{ message: string }>(`/libraries/${id}/scan`, { method: "POST" }),
};
