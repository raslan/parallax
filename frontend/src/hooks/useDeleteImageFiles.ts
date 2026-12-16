import { useLiveClips } from "@/hooks/useLiveClips";
import { useMoveToOriginals } from "@/hooks/useMoveToOriginals";
import { imageApi, qk } from "@/lib/api";
import { liveClipAsk } from "@/lib/liveClips";
import type { ImageFile } from "@/types/image";

/** Also names the Live Photo clips that go with the picked images. */
export function useDeleteImageFiles(items: ImageFile[]) {
  const { clips, ready } = useLiveClips(items.filter((i) => i.live_clip).map((i) => i.id));
  return useMoveToOriginals(items, {
    kind: "image",
    noun: "image",
    note: (picked) => {
      const note = liveClipAsk([...picked], clips, ready);
      return note ? `${note} You can restore both from Originals.` : null;
    },
    move: async (picked, drop) => {
      await imageApi.deleteFiles([...picked]);
      drop(picked);
    },
    refresh: [qk.images(), qk.imageLibraries()],
  });
}
