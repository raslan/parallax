type EpisodeOrder = "playlist" | "upload_date" | "manual";

export interface Show {
  id: number;
  name: string;
  folder: string;
  episode_order: EpisodeOrder;
  write_metadata: boolean;
  created_at: string | null;
}

export interface ShowsSettings {
  base_dir: string;
}

export interface NewShowPayload {
  name: string;
  folder?: string;
}
