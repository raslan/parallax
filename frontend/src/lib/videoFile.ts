import type { CatalogueHeavy, CatalogueRow } from "@/types/catalogue";
import type { VideoFile } from "@/types/file";

function heavyValues(heavy?: CatalogueHeavy) {
  return {
    phash: heavy?.phash ?? null,
    phash_frames: heavy?.phash_frames ?? null,
    byte_hash: heavy?.byte_hash ?? null,
    shared_audio: heavy?.shared_audio ?? null,
    audio_tracks: heavy?.audio_tracks ?? null,
  };
}

const trackFacts = (row: CatalogueRow) => ({
  audio_count: row.audio_count ?? null,
  audio_langs: row.audio_langs ?? null,
  audio_codecs: row.audio_codecs ?? null,
  channels: row.channels ?? null,
  sub_langs: row.sub_langs ?? null,
});

/**
 * A catalogue video row (plus the heavy values the page asked for) as the full `VideoFile` the
 * tool pages' components read. What neither source carries is null: the pages never need it.
 */
export function catalogueToVideoFile(
  row: CatalogueRow,
  root: string,
  heavy?: CatalogueHeavy,
  favorite = false,
): VideoFile {
  return {
    favorite,
    id: row.id,
    library_id: row.library_id,
    path: `${root.replace(/\/+$/, "")}/${row.disk_rel_path ?? row.rel_path}`,
    filename: row.name,
    size: row.size ?? 0,
    duration: row.duration ?? null,
    codec_name: row.codec ?? null,
    video_bitrate: row.bitrate ?? null,
    status: row.status ?? "unknown",
    // The mtime stands in for the scan time: it changes when the file does, which busts the thumbnail.
    scanned_at: row.scanned ? String(row.mtime ?? 0) : null,
    transcoded_at: null,
    created_at: row.added_at ?? "",
    has_thumbnail: row.has_thumbnail,
    file_width: row.width ?? null,
    file_height: row.height ?? null,
    file_fps: row.fps ?? null,
    file_date: row.taken_at ?? null,
    file_mtime: row.mtime ?? null,
    ...heavyValues(heavy),
    ...trackFacts(row),
    container: null,
    subtitle_tracks: null,
    attachment_count: null,
  };
}

/** Index heavy rows by file id for the join. */
export function heavyById(rows: CatalogueHeavy[] | undefined): Map<number, CatalogueHeavy> {
  return new Map((rows ?? []).map((r) => [r.id, r]));
}
