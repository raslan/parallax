import { useState } from "react";
import { FolderSearch } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { AddLibraryPicker } from "@/components/observatory/AddLibraryPicker";
import { Button } from "@/components/ui/button";

/** What a page shows before any library is added: the way to add the first one. */
export function ChooseFolderState({ what }: { what: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <EmptyState
        icon={FolderSearch}
        title="Choose your media folder"
        description={`Pick the folder that holds your ${what}. Observatory only reads it and never changes your files.`}
        action={<Button onClick={() => setOpen(true)}>Choose folder</Button>}
      />
      <AddLibraryPicker open={open} onOpenChange={setOpen} />
    </>
  );
}
