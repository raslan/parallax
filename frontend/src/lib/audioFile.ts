import { extensionOf } from "@/lib/path";
import type { AudioFile } from "@/types/audio";
import type { CatalogueHeavy, CatalogueRow } from "@/types/catalogue";

/**
 * A catalogue audio row (plus the heavy values the page asked for) as the `AudioFile` the audio
 * pages' components read. What neither source carries is null: the pages never need it.
 */
export function catalogueToAudioFile(
  row: CatalogueRow,
  root: string,
  heavy?: CatalogueHeavy,
  favorite = false,
): AudioFile {
  const extension = extensionOf(row.name);
  return {
    favorite,
    id: row.id,
    library_id: row.library_id,
    path: `${root.replace(/\/+$/, "")}/${row.disk_rel_path ?? row.rel_path}`,
    filename: row.name,
    extension: extension ? `.${extension}` : null,
    size: row.size ?? 0,
    duration: row.duration ?? null,
    codec_name: row.codec ?? null,
    bitrate: row.bitrate ?? null,
    sample_rate: heavy?.sample_rate ?? null,
    channels: heavy?.channels ?? null,
    channel_layout: null,
    file_date: row.taken_at ?? null,
    file_mtime: row.mtime ?? null,
    status: row.status ?? "unknown",
    scan_error: null,
    scanned_at: null,
    compressed_at: null,
    shared_audio: heavy?.shared_audio ?? null,
    created_at: row.added_at ?? "",
  };
}
