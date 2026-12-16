import { req } from "./client";
import type { ToolboxStartRequest } from "@/types/toolbox";

export const toolboxApi = {
  start: (body: ToolboxStartRequest) =>
    req<{ job_id: number }>("/toolbox/start", { method: "POST", body: JSON.stringify(body) }),
};
