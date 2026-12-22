export interface AudioLibrary {
  id: number;
  name: string;
  path: string;
  created_at: string;
  last_scanned_at: string | null;
  file_count: number;
}

export interface AudioFile {
  favorite: boolean;
  id: number;
  library_id: number;
  path: string;
  filename: string;
  extension: string | null;
  size: number;
  duration: number | null;
  codec_name: string | null;
  bitrate: number | null;
  sample_rate: number | null;
  channels: number | null;
  channel_layout: string | null;
  file_date: number | null;
  file_mtime: number | null;
  status: string;
  scan_error: string | null;
  scanned_at: string | null;
  compressed_at: string | null;
  /** JSON [[otherFileId, share of the shorter one found in the other], ...], set by Find duplicates. */
  shared_audio: string | null;
  created_at: string;
}

export interface AudioAboveTarget {
  file_ids: number[];
  skip_ids: number[];
  same_codec_headroom_pct: number;
}

export interface AudioCodec {
  id: string;
  label: string;
  encoder: string;
  ext: string;
  bitrate_min: number;
  bitrate_default: number;
  bitrate_max: number;
  tiers: { max_kbps: number; label: string }[];
}
