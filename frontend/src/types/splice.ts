type SpliceVerdict = "copy" | "reencode";
export interface SpliceAudioTrack {
  ordinal: number;
  language: string | null;
  title: string | null;
  default: boolean;
  codec: string | null;
  channels: number | null;
}
export interface SplicePreflightFile {
  audio_tracks?: SpliceAudioTrack[];
  /** The track the merge takes; null for a file without audio. */
  audio_track?: number | null;
  file_id: number;
  filename: string;
  size: number;
  duration: number | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  vcodec: string | null;
  acodec: string | null;
  reasons: string[];
}
export interface SplicePreflight {
  verdict: SpliceVerdict;
  reference_file_id: number;
  output_ext: string;
  output_dir: string;
  library_root: string;
  name_conflict: boolean;
  free_bytes: number;
  total_duration: number;
  total_size: number;
  /** What Keep subtitles will lose; empty when it is off. */
  subtitle_notes?: string[];
  files: SplicePreflightFile[];
}
export interface SplicePreflightRequest {
  file_ids: number[];
  reference_file_id?: number | null;
  output_name?: string | null;
  output_dir?: string | null;
  codec?: string;
  /** File id to audio track, only for files where one was picked. */
  audio_tracks?: Record<number, number>;
  subtitles?: boolean;
}
interface SpliceReencode {
  codec: string;
  crf: number;
  speed: string;
  reference_file_id: number | null;
  force_cpu: boolean;
}
export interface SpliceMergeRequest {
  file_ids: number[];
  output_name: string;
  output_dir: string | null;
  chapters: boolean;
  reencode: SpliceReencode | null;
  audio_tracks?: Record<number, number>;
  subtitles?: boolean;
}
