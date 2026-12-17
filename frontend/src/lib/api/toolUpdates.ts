import { req } from "./client";
import type { ToolStatusList } from "@/types/toolUpdates";

export const toolUpdatesApi = {
  toolUpdates: () => req<ToolStatusList>("/tool-updates"),
};
