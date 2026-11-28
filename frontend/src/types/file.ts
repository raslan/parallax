/** One audio stream of a video, as the scan recorded it. */
export interface AudioTrack {
  index: number | null;
  codec: string | null;
  channels: number | null;
  layout: string | null;
  sample_rate: number | null;
  /** Bits per second, null when the file does not say. */
  bitrate: number | null;
  language: string | null;
  title: string | null;
  default: boolean;
}

/** One embedded subtitle stream of a video, as the scan recorded it. */
interface SubtitleTrack {
  index: number | null;
  codec: string | null;
  language: string | null;
  title: string | null;
  default: boolean;
  forced: boolean;
}

export interface VideoFile {
  id: number;
  library_id: number;
  path: string;
  filename: string;
  size: number;
  duration: number | null;
  codec_name: string | null;
  video_bitrate: number | null;
  status: string;
  scanned_at: string | null;
  transcoded_at: string | null;
  created_at: string;
  has_thumbnail: boolean;
  file_width: number | null;
  file_height: number | null;
  file_fps: number | null;
  file_date: number | null;
  file_mtime: number | null;
  phash: string | null;
  phash_frames: string | null;
  byte_hash: string | null;
  /** JSON [[otherFileId, share of the shorter one found in the other], ...], set by Extract. */
  shared_audio: string | null;
  container: string | null;
  /** null: scanned before tracks were recorded; []: the file has none. */
  audio_tracks: AudioTrack[] | null;
  subtitle_tracks: SubtitleTrack[] | null;
  attachment_count: number | null;
}

export interface FilesResponse {
  items: VideoFile[];
  total: number;
  page: number;
  page_size: number;
}
