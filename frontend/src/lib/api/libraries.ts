import { req } from "./client";
import type { Library } from "@/types/library";

export const librariesApi = {
  getLibraries: () => req<Library[]>("/libraries"),
  createLibrary: (body: { name: string; path: string; split_into_sublibraries?: boolean }) =>
    req<Library[]>("/libraries", { method: "POST", body: JSON.stringify(body) }),
  deleteLibrary: (id: number, delete_leftovers = false) =>
    req<void>(`/libraries/${id}?delete_leftovers=${delete_leftovers}`, { method: "DELETE" }),
  libraryLeftovers: (id: number) =>
    req<{ has_leftovers: boolean; dir_name: string; count: number; total_bytes: number }>(
      `/libraries/${id}/leftovers`,
    ),
  scanLibrary: (id: number) =>
    req<{ message: string }>(`/libraries/${id}/scan`, { method: "POST" }),
};
