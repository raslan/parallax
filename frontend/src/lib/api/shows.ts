import { BASE, req } from "./client";
import type {
  NewShowFolder,
  NewShowPayload,
  NewSourcePayload,
  Show,
  ShowEpisode,
  ShowFolderChange,
  ShowMoveResult,
  ShowRemovalPreview,
  ShowReorderResult,
  ShowReorderSeason,
  ShowProbe,
  ShowSettingsPatch,
  ShowSource,
  ShowsSettings,
  ShowVideo,
  SourceChangePreview,
  SourceRenumberPreview,
  SourceChanges,
  SourceRemovalPreview,
  SyncAllResult,
} from "@/types/shows";

export const showsApi = {
  listShows: () => req<Show[]>("/shows"),
  getShow: (id: number) => req<Show>(`/shows/${id}`),
  newShowFolder: (name: string, baseDir: string) =>
    req<NewShowFolder>(`/shows/folder-preview?${new URLSearchParams({ name, base_dir: baseDir })}`),
  createShow: (body: NewShowPayload) =>
    req<Show>("/shows", { method: "POST", body: JSON.stringify(body) }),
  updateShow: (id: number, body: Partial<Pick<Show, "name"> & ShowSettingsPatch>) =>
    req<Show>(`/shows/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  changeShowFolder: (id: number, baseDir: string, move: boolean, dryRun = false) =>
    req<ShowFolderChange>(`/shows/${id}/folder`, {
      method: "POST",
      body: JSON.stringify({ base_dir: baseDir, move, dry_run: dryRun }),
    }),
  cancelShowFolderMove: (id: number) => req<void>(`/shows/${id}/folder/cancel`, { method: "POST" }),
  moveShowVideos: (showId: number, videoIds: number[], season: number | null, dryRun = false) =>
    req<ShowMoveResult>(`/shows/${showId}/videos/move`, {
      method: "POST",
      body: JSON.stringify({ video_ids: videoIds, season, dry_run: dryRun }),
    }),
  reorderShow: (
    showId: number,
    seasons: ShowReorderSeason[],
    opts: { removeSeasons?: number[]; dryRun?: boolean } = {},
  ) =>
    req<ShowReorderResult>(`/shows/${showId}/reorder`, {
      method: "POST",
      body: JSON.stringify({
        seasons,
        remove_seasons: opts.removeSeasons ?? [],
        dry_run: opts.dryRun ?? false,
      }),
    }),
  cutShowSeason: (showId: number, videoId: number, dryRun = false) =>
    req<ShowMoveResult>(`/shows/${showId}/videos/cut`, {
      method: "POST",
      body: JSON.stringify({ video_id: videoId, dry_run: dryRun }),
    }),
  deleteShow: (id: number, deleteFiles = false) =>
    req<void>(`/shows/${id}${deleteFiles ? "?delete_files=true" : ""}`, { method: "DELETE" }),
  showRemovalPreview: (id: number) => req<ShowRemovalPreview>(`/shows/${id}/removal-preview`),
  probeShowUrl: (url: string) =>
    req<ShowProbe>("/shows/probe", { method: "POST", body: JSON.stringify({ url }) }),
  listShowVideos: (url: string, shorts: boolean, live: boolean) =>
    req<ShowVideo[]>("/shows/videos", {
      method: "POST",
      body: JSON.stringify({ url, shorts, live }),
    }),
  addShowSource: (showId: number, body: NewSourcePayload) =>
    req<ShowSource>(`/shows/${showId}/sources`, { method: "POST", body: JSON.stringify(body) }),
  addShowSourcesBulk: (showId: number, sources: NewSourcePayload[]) =>
    req<ShowSource[]>(`/shows/${showId}/sources/bulk`, {
      method: "POST",
      body: JSON.stringify({ sources }),
    }),
  deleteShowSource: (showId: number, sourceId: number, deleteVideos = false) =>
    req<void>(`/shows/${showId}/sources/${sourceId}${deleteVideos ? "?delete_videos=true" : ""}`, {
      method: "DELETE",
    }),
  showSourceRemovalPreview: (showId: number, sourceId: number) =>
    req<SourceRemovalPreview>(`/shows/${showId}/sources/${sourceId}/removal-preview`),
  updateShowSource: (showId: number, sourceId: number, body: SourceChanges) =>
    req<ShowSource>(`/shows/${showId}/sources/${sourceId}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  showSourceChangePreview: (
    showId: number,
    sourceId: number,
    ask: { shorts: boolean | null; live: boolean | null },
  ) => {
    const params = new URLSearchParams();
    if (ask.shorts !== null) params.set("include_shorts", String(ask.shorts));
    if (ask.live !== null) params.set("include_live", String(ask.live));
    return req<SourceChangePreview>(
      `/shows/${showId}/sources/${sourceId}/change-preview?${params}`,
    );
  },
  showSourceRenumberPreview: (showId: number, sourceId: number, seasonNumber: number) =>
    req<SourceRenumberPreview>(
      `/shows/${showId}/sources/${sourceId}/renumber-preview?season_number=${seasonNumber}`,
    ),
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
