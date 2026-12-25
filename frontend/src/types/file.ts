export interface AudioTrack {
  index: number | null;
  codec: string | null;
  channels: number | null;
  layout: string | null;
  sample_rate: number | null;
  bitrate: number | null;
  language: string | null;
  title: string | null;
  default: boolean;
}

interface SubtitleTrack {
  index: number | null;
  codec: string | null;
  language: string | null;
  title: string | null;
  default: boolean;
  forced: boolean;
}

export interface VideoFile {
  favorite: boolean;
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
  /** Summed up from the tracks, so a page can filter without loading them. Null when unknown. */
  audio_count: number | null;
  /** Language codes, "" for a track that names none. */
  audio_langs: string[] | null;
  audio_codecs: string[] | null;
  /** Of the audio track that has the most. */
  channels: number | null;
  sub_langs: string[] | null;
  subtitle_tracks: SubtitleTrack[] | null;
  attachment_count: number | null;
}
