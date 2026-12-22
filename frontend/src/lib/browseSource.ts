import { api } from "@/lib/api";
import { qk } from "@/lib/api/queryKeys";
import type { FileDetails, OrganizeFile, OrganizeFolder, ScanState } from "@/types/organize";
import type { StreamPrepareStatus } from "@/types/stream";

/**
 * The server side of one folder-browsing page: its cache keys and calls. The browse hooks
 * and `FileBrowser` take one, so Organize and Audio Controls share them. Pass one of the
 * module constants below: hooks rely on its members keeping their identity.
 */
export interface BrowseSource {
  rootKey: readonly string[];
  scanKey: readonly string[];
  /** No path = the prefix of every folder listing. */
  folderKey: (path?: string) => readonly string[];
  filesKey: (path?: string) => readonly string[];
  detailsKey: (path: string) => readonly string[];
  getRoot: () => Promise<{ root: string | null }>;
  putRoot: (path: string) => Promise<{ root: string | null }>;
  getScan: () => Promise<ScanState>;
  startScan: (force: boolean) => Promise<ScanState>;
  getFolder: (path: string) => Promise<OrganizeFolder>;
  getFiles: (path: string) => Promise<OrganizeFile[]>;
  getDetails: (paths: string[]) => Promise<Record<string, FileDetails | null>>;
  thumbnailUrl: (path: string) => string;
  fileUrl: (path: string) => string;
  /** For audio files the browser cannot play; `fileUrl` when omitted. */
  audioUrl?: (path: string) => string;
  prepareStream: (path: string) => Promise<StreamPrepareStatus>;
  streamStatus: (path: string) => Promise<StreamPrepareStatus>;
}

export const organizeSource: BrowseSource = {
  rootKey: qk.organizeRoot(),
  scanKey: qk.organizeScan(),
  folderKey: qk.organizeFolder,
  filesKey: qk.organizeFiles,
  detailsKey: qk.organizeDetails,
  getRoot: () => api.getOrganizeRoot(),
  putRoot: (path) => api.putOrganizeRoot(path),
  getScan: () => api.getOrganizeScan(),
  startScan: (force) => api.startOrganizeScan(force),
  getFolder: (path) => api.getOrganizeFolder(path),
  getFiles: (path) => api.getOrganizeFiles(path),
  getDetails: async (paths) => (await api.getOrganizeDetails(paths)).details,
  thumbnailUrl: (path) => api.organizeThumbnailUrl(path),
  fileUrl: (path) => api.organizeFileUrl(path),
  audioUrl: (path) => api.organizeAudioUrl(path),
  prepareStream: (path) => api.organizeStreamPrepare(path),
  streamStatus: (path) => api.organizeStreamPrepareStatus(path),
};

export const audioControlsSource: BrowseSource = {
  rootKey: qk.audioControlsRoot(),
  scanKey: qk.audioControlsScan(),
  folderKey: qk.audioControlsFolder,
  filesKey: qk.audioControlsFiles,
  detailsKey: qk.audioControlsDetails,
  getRoot: () => api.getAudioControlsRoot(),
  putRoot: (path) => api.putAudioControlsRoot(path),
  getScan: () => api.getAudioControlsScan(),
  startScan: (force) => api.startAudioControlsScan(force),
  getFolder: (path) => api.getAudioControlsFolder(path),
  getFiles: (path) => api.getAudioControlsFiles(path),
  getDetails: async (paths) => (await api.getAudioControlsDetails(paths)).details,
  thumbnailUrl: (path) => api.audioControlsThumbnailUrl(path),
  fileUrl: (path) => api.audioControlsFileUrl(path),
  prepareStream: (path) => api.audioControlsStreamPrepare(path),
  streamStatus: (path) => api.audioControlsStreamPrepareStatus(path),
};
