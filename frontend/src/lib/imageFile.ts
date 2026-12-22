import type { CatalogueHeavy, CatalogueRow } from "@/types/catalogue";
import type { ImageFile } from "@/types/image";

/**
 * A catalogue image row (plus the heavy values the page asked for) as the `ImageFile` the image
 * components read. What neither source carries is null: the pages never need it.
 */
export function catalogueToImageFile(
  row: CatalogueRow,
  root: string,
  heavy?: CatalogueHeavy,
  favorite = false,
): ImageFile {
  return {
    favorite,
    id: row.id,
    library_id: row.library_id,
    path: `${root.replace(/\/+$/, "")}/${row.disk_rel_path ?? row.rel_path}`,
    filename: row.name,
    extension: row.codec ?? "",
    size: row.size ?? 0,
    width: row.width ?? null,
    height: row.height ?? null,
    exif_date: row.taken_at ?? null,
    exif_gps: null,
    exif_camera: row.camera ?? null,
    file_mtime: row.mtime ?? null,
    status: row.status ?? "pending",
    scan_error: null,
    // The mtime stands in for the scan time: it changes when the file does, which busts the thumbnail.
    scanned_at: row.scanned ? String(row.mtime ?? 0) : null,
    created_at: row.added_at ?? "",
    has_thumbnail: row.has_thumbnail,
    detections: (heavy?.detections ?? []).map((d, i) => ({
      ...d,
      id: i,
      image_id: row.id,
      bbox_json: null,
    })),
    content_scanned: row.has.includes("detections"),
    phash: heavy?.phash ?? null,
    live_clip: row.live_clip ?? null,
  };
}
