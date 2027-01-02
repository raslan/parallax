export type EpisodeOrder = "playlist" | "upload_date" | "manual";

type SeasonRule = "fixed" | "uploader" | "year" | "cuts";
export type FirstSyncMode = "all" | "latest" | "from_video";

export interface SourceRemovalPreview {
  videos: number;
  files: number;
}

export interface ShowRemovalPreview {
  videos: number;
  files: number;
  folder_stays: boolean;
}

export interface ShowSource {
  id: number;
  show_id: number;
  position: number;
  url: string;
  kind: "channel" | "playlist" | "video";
  title: string;
  season_rule: SeasonRule;
  season_number: number;
  hold_for_review: boolean;
  include_shorts: boolean;
  include_live: boolean;
  first_sync_mode: FirstSyncMode;
  first_sync_value: string | null;
  first_synced_at: string | null;
  /** The source's season exists, so its season number can no longer change. */
  season_locked: boolean;
}

/** The fields of a source that can be edited after it was added; only changed ones are sent. */
export type SourceChanges = Partial<
  Pick<
    ShowSource,
    "season_rule" | "season_number" | "hold_for_review" | "include_shorts" | "include_live"
  >
> & {
  /** With a new number for an existing season: also renumber that season's videos. */
  move_existing?: boolean;
};

/** What renumbering a source's season would do, or why it would be refused. */
export interface SourceRenumberPreview {
  season: number | null;
  to: number;
  renamed: number;
  files: number;
  held: number;
  records: number;
  refusal: string | null;
}

export interface SectionChange {
  direction: "on" | "off";
  supported: boolean;
  /** On: videos the next sync would fetch, null when the source could not be listed. Off: the videos already in the show. */
  count: number | null;
  held: number;
  episode_ids: number[];
}

export interface SourceChangePreview {
  shorts: SectionChange | null;
  live: SectionChange | null;
}

interface ShowDownloadOptions {
  quality: string;
  codec: string;
  download_subs: boolean;
  sub_langs: string;
  impersonate: string | null;
  embed_metadata: boolean;
  embed_chapters: boolean;
}

export interface ShowSettingsPatch {
  episode_order: EpisodeOrder;
  write_metadata: boolean;
  options: ShowDownloadOptions;
}

export interface Show {
  id: number;
  name: string;
  folder: string;
  episode_order: EpisodeOrder;
  write_metadata: boolean;
  options: ShowDownloadOptions;
  created_at: string | null;
  last_synced_at: string | null;
  sources: ShowSource[];
  episode_count: number;
  season_count: number;
  held_count: number;
  missing_count: number;
  syncing: boolean;
  has_poster: boolean;
  season_numbers_in_use: number[];
}

export type EpisodeState =
  | "downloading"
  | "held"
  | "filed"
  | "missing"
  | "deleted"
  | "rejected"
  | "skipped"
  | "failed";

export interface ShowEpisode {
  id: number;
  video_id: string;
  title: string;
  uploader: string | null;
  upload_date: string | null;
  duration: number | null;
  thumbnail_url: string | null;
  season: number | null;
  season_title: string | null;
  episode: number | null;
  state: EpisodeState;
  source_id: number | null;
  path: string | null;
  last_error: string | null;
  /** Set by the page from the favorites match. */
  favorite?: boolean;
}

export type SyncVideoState =
  | "waiting"
  | "downloading"
  | "downloaded"
  | "filed"
  | "held"
  | "failed"
  | "unavailable";

export interface SyncVideo {
  id: number;
  title: string;
  state: SyncVideoState;
  reason: string | null;
}

interface SyncFailure {
  id: number;
  title: string;
  reason: string | null;
}

/** What the last finished sync did. The server keeps it until the next one. */
export interface SyncSummary {
  finished_at: string;
  added: number;
  held: number;
  failed: SyncFailure[];
  unavailable: SyncFailure[];
  errors: string[];
  stopped: boolean;
  /** Videos left for the next sync because a site limited the connection. */
  waiting: number;
  /** The site that did, which ended the sync early. */
  limited_by: string | null;
}

/** A move of the show's folder: the one that runs, or how the last one went. */
export interface ShowFolderMove {
  old: string;
  new: string;
  active: boolean;
  phase: "moving" | "copying" | "finishing";
  /** What was copied is being removed; then the move is gone from the stream. */
  cancelling: boolean;
  files: number;
  files_done: number;
  /** In bytes, 0 when the move copies nothing. */
  size: number;
  size_done: number;
  error: string | null;
  /** The first files that stayed in the old folder, and how many did. */
  left: string[];
  left_files: number;
}

/** What changing a show's folder would do, or why it cannot be done. */
export interface ShowFolderChange {
  old_folder: string;
  new_folder: string;
  refusal: string | null;
  started: boolean;
  /** Files in the old folder: all of them move, or all of them stay. */
  files: number;
  size: number;
  untracked_files: number;
  untracked: string[];
  same_drive: boolean;
  free: number;
  episodes: number;
  found: number;
  missing: string[];
}

export interface SyncSnapshot {
  move: ShowFolderMove | null;
  active: boolean;
  phase: "listing" | "downloading" | "filing" | null;
  error: string | null;
  errors: string[];
  /** Every video of the run. Null in a message means the list did not change. */
  queue: SyncVideo[] | null;
  summary: SyncSummary | null;
  total: number;
  done: number;
  waiting: number;
  /** The site that limits the connection: no more videos are started. */
  limited_by: string | null;
  queued: number;
  videos: {
    id: number;
    title: string;
    progress: number;
    speed: string | null;
    eta: string | null;
  }[];
}

export interface SyncAllResult {
  started: number[];
  skipped: number[];
}

export interface PlaylistRef {
  id: string;
  title: string;
  url: string;
}

export interface ShowProbe {
  kind: "channel" | "playlist" | "video";
  id: string;
  title: string;
  playlists: PlaylistRef[];
  supports_sections: boolean;
}

export interface ShowReorderSeason {
  /** null is a new season. */
  season: number | null;
  video_ids: number[];
}

export interface ShowReorderResult {
  changed: number;
  created: number[];
  emptied: number[];
  removed: number[];
}

export interface ShowMoveResult {
  season: number;
  moved: number;
  renumbered: number;
  sources: number[];
  shifted: number[];
  emptied: number[];
}

export interface ShowVideo {
  video_id: string;
  title: string | null;
  duration: number | null;
  thumbnail: string | null;
  uploader: string | null;
  section: "videos" | "shorts" | "live";
}

export interface NewSourcePayload {
  url: string;
  season_rule: SeasonRule;
  season_number: number;
  hold_for_review: boolean;
  include_shorts: boolean;
  include_live: boolean;
  first_sync_mode: FirstSyncMode;
  first_sync_value: string | null;
}

export interface ShowsSettings {
  base_dir: string;
}

export interface NewShowPayload {
  name: string;
  base_dir?: string;
}

/** The folder a new show would get. `folder` is null when the name cannot be used. */
export interface NewShowFolder {
  folder: string | null;
  exists: boolean;
  problem: string | null;
}
