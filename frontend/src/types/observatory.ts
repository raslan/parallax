import type { FieldDef, useQueryBuilder } from "@/hooks/useQueryBuilder";
import type { GridSize } from "@/lib/observatoryGrid";

export type ObsKind = "video" | "image" | "audio";

export type ObsSort =
  "name" | "extension" | "size" | "duration" | "bitrate" | "date" | "added" | "modified";
export type ObsSortDir = "asc" | "desc";

/** The Library page's All / Photos / Videos switch. */
export type LibraryKind = "all" | "image" | "video";
export type LibraryBrowse = "browse" | "favorites";
/** Favorites grouped under their folders, or one flat list. */
export type FavoritesLayout = "folders" | "all";

/**
 * What a page's "View & Filter" sets: the current choices and how to change them. A page leaves
 * out the pair of a control it does not have.
 */
export type ObsViewOptions = {
  /** The quick file-name filter. */
  search: string;
  onSearch: (v: string) => void;
  kind?: LibraryKind;
  onKind?: (v: LibraryKind) => void;
  gridSize?: GridSize;
  onGridSize?: (v: GridSize) => void;
  sort: ObsSort;
  sortDir: ObsSortDir;
  /** Choose a sort key; it starts in its own direction. */
  onSort: (v: ObsSort) => void;
  /** Flip the direction of the current sort. */
  onSortDir: () => void;
  /** False hides the sort: it orders files only (folders are always A to Z). */
  showSort: boolean;
  favoritesLayout?: FavoritesLayout;
  onFavoritesLayout?: (v: FavoritesLayout) => void;
  /** The fields the filters offer. */
  registry: FieldDef<ObsEntry>[];
  /** The filter conditions and how to change them. */
  builder: ReturnType<typeof useQueryBuilder<ObsEntry>>;
};

export type ObsEntry = {
  /** Path from the Observatory root, `/`-separated. Unique and the entry's identity. */
  relPath: string;
  name: string;
  kind: ObsKind;
  size: number;
  /** Seconds since the epoch. */
  mtime: number;
  /** The size as displayed (the scanner swaps it for EXIF orientations 5-8). Null for audio. */
  width: number | null;
  height: number | null;
  /** Seconds. Null for images. */
  duration: number | null;
  /** EXIF orientation 1-8 (5-8 display with width and height swapped); null when unknown. */
  orientation: number | null;
  /** The content date the file carries (seconds since the epoch), null when it has none. */
  takenAt: number | null;
  /** When a scan first saw the file (seconds since the epoch); null or absent on an old row. */
  addedAt?: number | null;
  /** The file is gone from disk. A missing entry keeps its favorite flag. */
  missing: boolean;
  favorite: boolean;
  /** A Live Photo's clip (an entry path the Library hides). Null or absent: none, or not looked for yet. */
  liveClip?: string | null;
  /** False for a photo whose clip has not been looked for yet (`liveClips` answers it); absent counts as checked. */
  liveChecked?: boolean;
};

/** `GET /observatory/all`: an entry plus the folder it sits in. */
export type ObsAllEntry = ObsEntry & {
  /** The folder the file sits in, a path from the library's top ("" for the top itself). */
  folder: string;
  /** The folder's display name: the name you gave it, else its own. */
  folderName: string;
};

/** `GET /subtitle-tracks`: the shape the video player takes (`SubtitleTrack`), camelCase on the wire. */
export type ObsSubtitleTracks = {
  lang: string;
  label: string;
  hearingImpaired: boolean;
  machineMade: boolean;
  url: string;
}[];

/** `POST /live-clips`: each asked path to its Live Photo clip's path, or null. */
export type ObsLiveClips = { clips: Record<string, string | null> };

export type ObsFolder = {
  relPath: string;
  name: string;
  alias: string | null;
  /** relPath of the picture the folder shows: the one the user picked, else the newest photo or
   * video anywhere inside it (by capture time, else mtime). Never a missing file or a paired
   * Live Photo clip. The server makes this choice; screens just show it. */
  cover: string | null;
  /** True only when `cover` is the user's own pick (not the automatic one). */
  coverPicked: boolean;
  /** The dominant colour of `cover` as `#rrggbb`, null when unknown or unreadable. */
  color: string | null;
  /** Direct children only. */
  counts: { video: number; image: number; audio: number; folders: number };
  /** Files at any depth inside, by kind (Live Photo clips not counted). */
  inside: { video: number; image: number; audio: number };
};

export type ObsBreadcrumb = { relPath: string; name: string };

export type ObsFolderView = {
  folder: ObsFolder;
  breadcrumbs: ObsBreadcrumb[];
  subfolders: ObsFolder[];
  entries: ObsEntry[];
};

export type ObsSearchResult = {
  folders: ObsFolder[];
  video: ObsEntry[];
  image: ObsEntry[];
  audio: ObsEntry[];
};

/** One media folder (library) Observatory browses (`GET /api/observatory/roots`). Every API call names its `id`. */
export type ObsRoot = {
  id: number;
  path: string;
  name: string;
  position: number;
  lastScanAt: string | null;
  lastScanStatus: ObsScanStatus | null;
  scanActive: boolean;
  /** The folder the Audio page opens in; null for the library's top. */
  audioStart: string | null;
  fileCount: number;
  /** What a removal could keep: favorites and folder names stored for this library. */
  favorites: number;
  names: number;
};

/** `POST /roots/{id}/restore`: the revived library plus the scan it started. */
export type ObsRootAdded = ObsRoot & { jobId: number };

/** A removed library and what is kept for it (`GET /roots?removed=true`). */
export type ObsRemovedRoot = {
  id: number;
  path: string;
  name: string;
  favorites: number;
  names: number;
};

type ObsScanStatus = "ok" | "unavailable" | "root_changed";

/** `POST /scan`: the queued scan job. */
export type ObsScanStarted = { jobId: number };

/** What `PUT /favorites` answers. */
export type ObsFavoriteResult = { relPath: string; favorite: boolean };

export type ObsThumbSize = 240 | 480 | 960;

export type ObsFolderOptions = { kind?: ObsKind; sort?: ObsSort; dir?: ObsSortDir };
