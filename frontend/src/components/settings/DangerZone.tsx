import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { Loader2, OctagonAlert, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/hooks/useConfirm";

export function DangerZone() {
  const navigate = useNavigate();
  const confirm = useConfirm();

  const purge = useMutation({
    mutationFn: () => api.purgeLibraryData(),
    onSuccess: () => navigate("/libraries"),
    // Said in the card, next to the button that failed.
    meta: { skipErrorToast: true },
  });

  const handlePurge = async () => {
    const ok = await confirm({
      title: "Purge all library data?",
      description:
        "This will permanently delete all library records, file metadata, thumbnails, and keyframes from Parallax's database. Your actual media files on disk will not be touched. This cannot be undone.",
      confirmText: "Yes, purge everything",
      destructive: true,
    });
    if (ok) purge.mutate();
  };

  return (
    <div className="border border-destructive/30 rounded-lg p-5 space-y-3">
      <div className="flex items-center gap-2 text-destructive">
        <OctagonAlert className="h-4 w-4 shrink-0" />
        <p className="text-sm font-semibold">Danger Zone</p>
      </div>
      <div className="flex items-center justify-between gap-4 max-md:flex-col max-md:items-start">
        <div>
          <p className="text-sm font-medium">Purge all library data</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            Removes all libraries, file records, thumbnails, and keyframes from Parallax. Settings
            and downloaded AI models are kept, as are your usage statistics (clear those under
            Statistics). Files on disk are not touched.
          </p>
        </div>
        <Button
          variant="destructive"
          size="sm"
          className="shrink-0 pointer-coarse:h-11"
          disabled={purge.isPending}
          onClick={handlePurge}
        >
          {purge.isPending ? (
            <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
          ) : (
            <Trash2 className="h-3.5 w-3.5 mr-1.5" />
          )}
          Purge
        </Button>
      </div>
      {purge.isError && (
        <p role="alert" className="text-sm text-destructive">
          Purge failed — check backend logs.
        </p>
      )}
    </div>
  );
}
