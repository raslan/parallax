import { toast } from "sonner";

/** One toast for the per-file refusals of a bulk call: the first three by name, then a count. */
export function toastFailureList(
  title: string,
  failed: { path: string; error: string }[],
  nameOf: (path: string) => string,
  note?: string,
): void {
  const lines = failed.slice(0, 3).map((f) => `${nameOf(f.path)}: ${f.error}`);
  if (failed.length > 3) lines.push(`and ${failed.length - 3} more`);
  if (note) lines.push(note);
  toast.error(title, { description: lines.join("\n") });
}
