import { req } from "./client";
import type { CreditsResponse } from "@/types/credits";

export const creditsApi = {
  get: () => req<CreditsResponse>("/credits"),
};
