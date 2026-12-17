type EpisodeOrder = "playlist" | "upload_date" | "manual";

type SeasonRule = "fixed" | "uploader" | "year" | "cuts";
export type FirstSyncMode = "all" | "latest" | "from_video";

export interface ShowSource {
  id: number;
  show_id: number;
  position: number;
  url: string;
  kind: "channel" | "playlist";
  title: string;
  season_rule: SeasonRule;
  season_number: number;
  hold_for_review: boolean;
  include_shorts: boolean;
  include_live: boolean;
  first_sync_mode: FirstSyncMode;
  first_sync_value: string | null;
  first_synced_at: string | null;
}

export interface Show {
  id: number;
  name: string;
  folder: string;
  episode_order: EpisodeOrder;
  write_metadata: boolean;
  created_at: string | null;
  sources: ShowSource[];
}

export interface PlaylistRef {
  id: string;
  title: string;
  url: string;
}

export interface ShowProbe {
  kind: "channel" | "playlist";
  id: string;
  title: string;
  playlists: PlaylistRef[];
  supports_sections: boolean;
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
  folder?: string;
}
