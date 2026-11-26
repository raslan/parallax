import { useState } from "react";
import { FolderSearch } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { RootPicker } from "@/components/observatory/RootPicker";
import { Button } from "@/components/ui/button";
import { useObservatoryScan } from "@/hooks/observatory/useObservatoryScan";

/** What a page shows before any folder is chosen: the way to choose one. */
export function ChooseFolderState({ what }: { what: string }) {
  const [open, setOpen] = useState(false);
  const { setRoot } = useObservatoryScan();
  return (
    <>
      <EmptyState
        icon={FolderSearch}
        title="Choose your media folder"
        description={`Pick the folder that holds your ${what}. Observatory only reads it and never changes your files.`}
        action={<Button onClick={() => setOpen(true)}>Choose folder</Button>}
      />
      <RootPicker
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setRoot.reset();
        }}
        current={null}
        pending={setRoot.isPending}
        error={setRoot.error}
        onSubmit={(path, confirm) =>
          setRoot.mutate({ path, confirm }, { onSuccess: () => setOpen(false) })
        }
      />
    </>
  );
}
