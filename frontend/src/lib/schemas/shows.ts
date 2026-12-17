import { z } from "zod";

export const newShowSchema = z.object({
  name: z.string().trim().min(1, "Give the show a name").max(256, "That name is too long"),
  folder: z
    .string()
    .trim()
    .refine((v) => v === "" || v.startsWith("/"), "The folder must be a full path"),
});

export type NewShowValues = z.infer<typeof newShowSchema>;
