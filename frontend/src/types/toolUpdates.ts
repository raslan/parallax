export interface ToolStatus {
  id: "gallery" | "ytdlp" | "node";
  installed: string | null;
  latest: string | null;
  update_available: boolean;
}

export interface ToolStatusList {
  tools: ToolStatus[];
  checked_at: string | null;
}
