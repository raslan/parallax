import { librariesApi } from "./libraries";
import { filesApi } from "./files";
import { jobsApi } from "./jobs";
import { duplicatesApi } from "./duplicates";
import { cleanupApi } from "./cleanup";
import { filesystemApi } from "./filesystem";
import { settingsApi } from "./settings";
import { ytdlpApi } from "./ytdlp";
import { identifyApi } from "./identify";
import { downloadsApi } from "./downloads";
import { galleriesApi } from "./galleries";
import { organizeApi } from "./organize";
import { catalogueApi } from "./catalogue";
import { libraryFoldersApi } from "./libraryFolders";
import { toolUpdatesApi } from "./toolUpdates";
import { showsApi } from "./shows";
import { audioControlsApi } from "./audioControls";

export const api = {
  ...audioControlsApi,
  ...toolUpdatesApi,
  ...librariesApi,
  ...filesApi,
  ...jobsApi,
  ...duplicatesApi,
  ...cleanupApi,
  ...filesystemApi,
  ...settingsApi,
  ...ytdlpApi,
  ...identifyApi,
  ...downloadsApi,
  ...galleriesApi,
  ...showsApi,
  ...organizeApi,
  ...catalogueApi,
  ...libraryFoldersApi,
};

export { qk } from "./queryKeys";
export { fileDetailsApi } from "./fileDetails";
export { imageApi } from "./images";
export { folderOpsApi } from "./folderOps";
export { modelsApi } from "./models";
export { subtitlesApi } from "./subtitles";
export { hardwareApi } from "./hardware";
export { subtitlePacksApi, speechModelsApi, languageModelApi } from "./subtitlePacks";
export { streamApi } from "./stream";
export { compressApi } from "./compress";
export { toolboxApi } from "./toolbox";
export { spliceApi } from "./splice";
export { statsApi } from "./stats";
export { audioLibrariesApi } from "./audioLibraries";
export { audioFilesApi } from "./audioFiles";
export { audioDuplicatesApi } from "./audioDuplicates";
export { audioCompressApi } from "./audioCompress";
export { audioToolboxApi } from "./audioToolbox";
export { maintenanceApi } from "./maintenance";
export { originalsApi, nameTaken } from "./originals";
export { upscaleApi } from "./upscale";
export { imageCompressApi } from "./imageCompress";
export { creditsApi } from "./credits";
export { observatoryApi } from "./observatory";
