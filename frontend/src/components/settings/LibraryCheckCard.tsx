import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api, qk } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";

const CHOICES = [
  { minutes: 5, label: "Every 5 minutes" },
  { minutes: 15, label: "Every 15 minutes" },
  { minutes: 60, label: "Every hour" },
  { minutes: 360, label: "Every 6 hours" },
  { minutes: 1440, label: "Once a day" },
];

/**
 * How often every library is checked against its folder for files that changed without the app
 * being told. Changes it does hear about show up within seconds whatever this is set to.
 */
export function LibraryCheckCard() {
  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: qk.settings(), queryFn: () => api.getSettings() });
  const save = useMutation({
    mutationFn: (minutes: number) => api.updateSettings({ library_check_minutes: minutes }),
    meta: { skipErrorToast: true },
    onSuccess: () => {
      toast.success("Saved");
      return queryClient.invalidateQueries({ queryKey: qk.settings() });
    },
    onError: (e) => toast.error(getErrorMessage(e, "Could not save the setting")),
  });

  const current = settings.data?.library_check_minutes;
  const choices =
    current === undefined || CHOICES.some((c) => c.minutes === current)
      ? CHOICES
      : [...CHOICES, { minutes: current, label: `Every ${current} minutes` }].sort(
          (a, b) => a.minutes - b.minutes,
        );

  return (
    <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border p-4">
      <div className="min-w-0 flex-1 basis-64">
        <p className="text-sm font-medium">Library check</p>
        <p className="text-sm text-muted-foreground">
          How often every folder is checked for files that were added, removed or changed without
          the app being told, for example from another computer or a network share. Changes it does
          hear about show up within seconds either way. Checking reads the folders and never writes
          to your files.
        </p>
      </div>
      <Select
        value={current === undefined ? undefined : String(current)}
        onValueChange={(v) => save.mutate(Number(v))}
        disabled={current === undefined || save.isPending}
      >
        <SelectTrigger aria-label="Library check" className="w-48 shrink-0 pointer-coarse:h-11">
          <SelectValue placeholder="Loading…" />
        </SelectTrigger>
        <SelectContent>
          {choices.map((c) => (
            <SelectItem key={c.minutes} value={String(c.minutes)}>
              {c.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
