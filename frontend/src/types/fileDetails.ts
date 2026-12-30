export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
export type JsonObject = { [key: string]: Json };

type DetailTool = "ffprobe" | "exiftool" | "mkvmerge";

/** What each tool said about a file. An image has no `mkvmerge`. */
export interface FileDetails {
  path: string;
  tools: Partial<Record<DetailTool, { data: JsonObject | null; error: string | null }>>;
}

export interface DetailGroup {
  title: string;
  values: [name: string, value: string][];
  /** Why the tool behind this group could not answer. */
  error?: string;
}
