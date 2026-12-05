import { useState } from "react";
import { FolderSearch } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { AddLibraryPicker } from "@/components/observatory/AddLibraryPicker";
import { ObButton } from "@/components/observatory/ObButton";

/** What a page shows before any library is added: the way to add the first one. */
export function ChooseFolderState({ what }: { what: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <EmptyState
        icon={FolderSearch}
        title="Choose your media folder"
        description={`Pick the folder that holds your ${what}. Observatory only reads it and never changes your files.`}
        action={<ObButton onClick={() => setOpen(true)}>Choose folder</ObButton>}
      />
      <AddLibraryPicker open={open} onOpenChange={setOpen} />
    </>
  );
}
