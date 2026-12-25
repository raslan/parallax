import type { FieldDef, useQueryBuilder } from "@/hooks/useQueryBuilder";
import type { FileSort, SortOption } from "@/lib/fileSort";
import type { GridSize } from "@/lib/observatoryGrid";
import type { CatalogueRow } from "@/types/catalogue";

export type ObsKind = "video" | "image" | "audio";

export type ObsSort = FileSort;
export type ObsSortDir = "asc" | "desc";

export type LibraryKind = "all" | "image" | "video";
export type LibraryBrowse = "browse" | "favorites";
export type FavoritesLayout = "folders" | "all";

/**
 * What a page's "View & Filter" sets: the current choices and how to change them. A page leaves
 * out the pair of a control it does not have.
 */
export type ObsViewOptions = {
  search: string;
  onSearch: (v: string) => void;
  kind?: LibraryKind;
  onKind?: (v: LibraryKind) => void;
  gridSize?: GridSize;
  onGridSize?: (v: GridSize) => void;
  /** The sorts the page's files have values for; all of them when left out. */
  sorts?: SortOption[];
  sort: ObsSort;
  sortDir: ObsSortDir;
  /** Choose a sort key; it starts in its own direction. */
  onSort: (v: ObsSort) => void;
  onSortDir: () => void;
  /** False hides the sort: it orders files only (folders are always A to Z). */
  showSort: boolean;
  favoritesFirst: boolean;
  onFavoritesFirst: () => void;
  favoritesLayout?: FavoritesLayout;
  onFavoritesLayout?: (v: FavoritesLayout) => void;
  registry: FieldDef<ObsEntry>[];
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
  /** A Live Photo's clip (an entry path the Library hides). Null or absent: none. */
  liveClip?: string | null;
  /** The catalogue row the entry was made from, which the shared filters read. Null for a favorite whose file is gone. */
  row?: CatalogueRow | null;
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

/** One library Observatory browses: a folder added in Settings. Every API call names its `id`. */
export type ObsRoot = {
  id: number;
  path: string;
  name: string;
  /** The folder the Library and Folders pages open in; null for the library's top. */
  mediaStart: string | null;
  /** The folder the Audio page opens in; null for the library's top. */
  audioStart: string | null;
  /** The types the folder is a library of, and each one's library id. */
  libraries: { kind: ObsKind; id: number }[];
  /** A scan of any of its types is running. */
  scanActive: boolean;
};

/** `GET /observatory/data`: what you chose in one library; the screens join it to the files. */
export type ObsUserData = {
  /** Newest first. */
  favorites: { path: string; createdAt: string }[];
  aliases: { folder: string; name: string }[];
  covers: { folder: string; path: string | null; color: string | null }[];
};

export type ObsFavoriteResult = { relPath: string; favorite: boolean };

export type ObsThumbSize = 240 | 480 | 960;

export type ObsFolderOptions = {
  kind?: ObsKind;
  sort?: ObsSort;
  dir?: ObsSortDir;
  favoritesFirst?: boolean;
};
