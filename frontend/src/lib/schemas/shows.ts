import { z } from "zod";
import type { Show, ShowSettingsPatch } from "@/types/shows";

export const newShowSchema = z.object({
  name: z.string().trim().min(1, "Give the show a name").max(256, "That name is too long"),
  folder: z
    .string()
    .trim()
    .refine((v) => v === "" || v.startsWith("/"), "The folder must be a full path"),
});

export type NewShowValues = z.infer<typeof newShowSchema>;

export const showSettingsSchema = z.object({
  folder: z.string().trim().startsWith("/", "The folder must be a full path"),
  episodeOrder: z.enum(["playlist", "upload_date", "manual"]),
  writeMetadata: z.boolean(),
  quality: z.string(),
  codec: z.string(),
  downloadSubs: z.boolean(),
  subLangs: z.string().trim().min(1, "Pick at least one language"),
  impersonate: z.string(),
  embedMetadata: z.boolean(),
  embedChapters: z.boolean(),
});

export type ShowSettingsValues = z.infer<typeof showSettingsSchema>;

export function showSettingsValues(show: Show): ShowSettingsValues {
  const o = show.options;
  return {
    folder: show.folder,
    episodeOrder: show.episode_order,
    writeMetadata: show.write_metadata,
    quality: o.quality,
    codec: o.codec,
    downloadSubs: o.download_subs,
    subLangs: o.sub_langs,
    impersonate: o.impersonate ?? "",
    embedMetadata: o.embed_metadata,
    embedChapters: o.embed_chapters,
  };
}

export function showSettingsPatch(v: ShowSettingsValues): ShowSettingsPatch {
  return {
    folder: v.folder,
    episode_order: v.episodeOrder,
    write_metadata: v.writeMetadata,
    options: {
      quality: v.quality,
      codec: v.codec,
      download_subs: v.downloadSubs,
      sub_langs: v.subLangs,
      impersonate: v.impersonate || null,
      embed_metadata: v.embedMetadata,
      embed_chapters: v.embedChapters,
    },
  };
}
