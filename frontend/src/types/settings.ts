interface DetectedGpu {
  vendor: string;
  label: string;
}

export interface Settings {
  max_concurrent_transcodes: number;
  max_concurrent_jobs: number;
  max_concurrent_audio_transcodes: number;
  max_concurrent_image_compress: number;
  tmdb_api_key: string;
  nudenet_model: string;
  speech_model: string;
  scan_batch_size: number;
  scan_prefetch: number;
  library_check_minutes: number;
  subtitle_languages: string;
  subtitle_sync_engine: string;
  subtitle_translate_drop_hi: boolean;
  gpu_accel_enabled: boolean;
  gpu_accel_count: number;
  download_dir: string;
  max_concurrent_downloads: number;
  shows_concurrent_downloads: number;
  shows_delay_seconds: number;
  shows_delay_jitter_seconds: number;
  ytdlp_channel: string;
  theme: string;
  encoder_family: string;
  concurrent_limit_hint: number | null;
  detected_gpus: DetectedGpu[];
}

export interface UpdateSettingsBody {
  max_concurrent_transcodes?: number;
  max_concurrent_jobs?: number;
  max_concurrent_audio_transcodes?: number;
  max_concurrent_image_compress?: number;
  tmdb_api_key?: string;
  nudenet_model?: string;
  speech_model?: string;
  scan_batch_size?: number;
  scan_prefetch?: number;
  library_check_minutes?: number;
  subtitle_languages?: string;
  subtitle_sync_engine?: string;
  subtitle_translate_drop_hi?: boolean;
  gpu_accel_enabled?: boolean;
  gpu_accel_count?: number;
  download_dir?: string;
  max_concurrent_downloads?: number;
  shows_concurrent_downloads?: number;
  shows_delay_seconds?: number;
  shows_delay_jitter_seconds?: number;
  ytdlp_channel?: string;
  theme?: string;
}
