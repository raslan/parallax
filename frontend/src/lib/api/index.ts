import { librariesApi } from "./libraries";
import { filesApi } from "./files";
import { jobsApi } from "./jobs";
import { duplicatesApi } from "./duplicates";
import { cleanupApi } from "./cleanup";
import { originalsApi } from "./originals";
import { filesystemApi } from "./filesystem";
import { settingsApi } from "./settings";
import { ytdlpApi } from "./ytdlp";
import { identifyApi } from "./identify";
import { downloadsApi } from "./downloads";
import { galleriesApi } from "./galleries";
import { organizeApi } from "./organize";
import { catalogueApi } from "./catalogue";
import { libraryFoldersApi } from "./libraryFolders";

export const api = {
  ...librariesApi,
  ...filesApi,
  ...jobsApi,
  ...duplicatesApi,
  ...cleanupApi,
  ...originalsApi,
  ...filesystemApi,
  ...settingsApi,
  ...ytdlpApi,
  ...identifyApi,
  ...downloadsApi,
  ...galleriesApi,
  ...organizeApi,
  ...catalogueApi,
  ...libraryFoldersApi,
};

export { qk } from "./queryKeys";
export { imageApi } from "./images";
export { modelsApi } from "./models";
export { subtitlesApi } from "./subtitles";
export { hardwareApi } from "./hardware";
export { subtitlePacksApi, speechModelsApi } from "./subtitlePacks";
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
export { audioOriginalsApi } from "./audioOriginals";
export { upscaleApi } from "./upscale";
export { imageCompressApi } from "./imageCompress";
export { creditsApi } from "./credits";
export { observatoryApi } from "./observatory";
