import { BASE, req } from "./client";
import type {
  NewShowPayload,
  NewSourcePayload,
  Show,
  ShowEpisode,
  ShowProbe,
  ShowSettingsPatch,
  ShowSource,
  ShowsSettings,
  ShowVideo,
  SyncAllResult,
} from "@/types/shows";

export const showsApi = {
  listShows: () => req<Show[]>("/shows"),
  getShow: (id: number) => req<Show>(`/shows/${id}`),
  createShow: (body: NewShowPayload) =>
    req<Show>("/shows", { method: "POST", body: JSON.stringify(body) }),
  updateShow: (id: number, body: Partial<Pick<Show, "name"> & ShowSettingsPatch>) =>
    req<Show>(`/shows/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  setShowCutPoint: (showId: number, sourceId: number, videoId: string, add: boolean) =>
    req<ShowSource>(`/shows/${showId}/sources/${sourceId}/cut-points`, {
      method: "POST",
      body: JSON.stringify({ video_id: videoId, add }),
    }),
  deleteShow: (id: number) => req<void>(`/shows/${id}`, { method: "DELETE" }),
  probeShowUrl: (url: string) =>
    req<ShowProbe>("/shows/probe", { method: "POST", body: JSON.stringify({ url }) }),
  listShowVideos: (url: string, shorts: boolean, live: boolean) =>
    req<ShowVideo[]>("/shows/videos", {
      method: "POST",
      body: JSON.stringify({ url, shorts, live }),
    }),
  addShowSource: (showId: number, body: NewSourcePayload) =>
    req<ShowSource>(`/shows/${showId}/sources`, { method: "POST", body: JSON.stringify(body) }),
  deleteShowSource: (showId: number, sourceId: number) =>
    req<void>(`/shows/${showId}/sources/${sourceId}`, { method: "DELETE" }),
  syncShow: (id: number) => req<{ started: boolean }>(`/shows/${id}/sync`, { method: "POST" }),
  cancelShowSync: (id: number) =>
    req<{ started: boolean }>(`/shows/${id}/sync/cancel`, { method: "POST" }),
  syncAllShows: () => req<SyncAllResult>("/shows/sync-all", { method: "POST" }),
  listShowEpisodes: (id: number) => req<ShowEpisode[]>(`/shows/${id}/videos`),
  approveShowVideo: (
    showId: number,
    videoId: number,
    body: { season?: number; episode?: number },
  ) =>
    req<ShowEpisode>(`/shows/${showId}/videos/${videoId}/approve`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  rejectShowVideo: (showId: number, videoId: number) =>
    req<ShowEpisode>(`/shows/${showId}/videos/${videoId}/reject`, { method: "POST" }),
  deleteShowVideo: (showId: number, videoId: number) =>
    req<ShowEpisode>(`/shows/${showId}/videos/${videoId}/delete`, { method: "POST" }),
  redownloadShowVideo: (showId: number, videoId: number) =>
    req<ShowEpisode>(`/shows/${showId}/videos/${videoId}/redownload`, { method: "POST" }),
  forgetShowVideo: (showId: number, videoId: number) =>
    req<void>(`/shows/${showId}/videos/${videoId}/forget`, { method: "POST" }),
  bulkShowVideos: (showId: number, kind: "forget" | "delete" | "redownload", videoIds: number[]) =>
    req<{ done: number[]; skipped: number[] }>(`/shows/${showId}/bulk/${kind}`, {
      method: "POST",
      body: JSON.stringify({ video_ids: videoIds }),
    }),
  approveAllShowVideos: (showId: number, videoIds?: number[]) =>
    req<{ approved: number; skipped: number[] }>(`/shows/${showId}/review/approve-all`, {
      method: "POST",
      body: JSON.stringify({ video_ids: videoIds }),
    }),
  showSyncStreamUrl: (id: number) => `${BASE}/shows/${id}/stream`,
  getShowsSettings: () => req<ShowsSettings>("/shows/settings"),
  putShowsSettings: (body: ShowsSettings) =>
    req<ShowsSettings>("/shows/settings", { method: "PUT", body: JSON.stringify(body) }),
};
