import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { observatoryApi } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";

/** Observatory's cached previews and converted audio: safe to clear, they are made again when asked for. */
export function ObservatoryCacheCard() {
  const clear = useMutation({
    mutationFn: () => observatoryApi.clearCache(),
    meta: { skipErrorToast: true },
    onSuccess: ({ removed }) =>
      toast.success(removed === 0 ? "Nothing to clear" : `Cleared ${removed} cached files`),
    onError: (e) => toast.error(getErrorMessage(e, "Could not clear the cache")),
  });
  return (
    <div className="flex items-start justify-between gap-3 rounded-lg border p-4">
      <div className="min-w-0">
        <p className="text-sm font-medium">Observatory cache</p>
        <p className="text-sm text-muted-foreground">
          Clear the cached previews and converted audio. They are made again the next time a photo
          or recording is opened. Your files, favorites and names are not touched.
        </p>
      </div>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="shrink-0 pointer-coarse:h-11"
        disabled={clear.isPending}
        onClick={() => clear.mutate()}
      >
        Clear cache
      </Button>
    </div>
  );
}
