import { req } from "./client";
import type { NewShowPayload, Show, ShowsSettings } from "@/types/shows";

export const showsApi = {
  listShows: () => req<Show[]>("/shows"),
  getShow: (id: number) => req<Show>(`/shows/${id}`),
  createShow: (body: NewShowPayload) =>
    req<Show>("/shows", { method: "POST", body: JSON.stringify(body) }),
  updateShow: (id: number, body: Partial<Pick<Show, "name" | "folder" | "episode_order">>) =>
    req<Show>(`/shows/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteShow: (id: number) => req<void>(`/shows/${id}`, { method: "DELETE" }),
  getShowsSettings: () => req<ShowsSettings>("/shows/settings"),
  putShowsSettings: (body: ShowsSettings) =>
    req<ShowsSettings>("/shows/settings", { method: "PUT", body: JSON.stringify(body) }),
};
