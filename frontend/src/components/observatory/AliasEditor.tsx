import { useState } from "react";
import { FitDialogContent } from "@/components/FitDialogContent";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ObButton } from "./ObButton";

const MAX = 120;

/**
 * Names a folder for display only. Blank clears it; the folder's path and files are never
 * touched. Saves the trimmed name, or null to go back to the folder's own name.
 */
export function AliasEditor({
  open,
  onOpenChange,
  folderName,
  alias,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  folderName: string;
  alias: string | null;
  onSave: (name: string | null) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <FitDialogContent role="dialog" aria-label="Rename folder" className="max-w-sm">
        <AliasForm
          folderName={folderName}
          alias={alias}
          onSave={(name) => {
            onSave(name);
            onOpenChange(false);
          }}
          onCancel={() => onOpenChange(false)}
        />
      </FitDialogContent>
    </Dialog>
  );
}

function AliasForm({
  folderName,
  alias,
  onSave,
  onCancel,
}: {
  folderName: string;
  alias: string | null;
  onSave: (name: string | null) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState(alias ?? folderName);
  const name = text.trim();
  const tooLong = name.length > MAX;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!tooLong) onSave(name || null);
      }}
    >
      <DialogHeader>
        <DialogTitle>Rename folder</DialogTitle>
        <p className="text-sm text-muted-foreground">Display name only. Files are not renamed.</p>
      </DialogHeader>
      <Input
        autoFocus
        aria-label="Display name"
        aria-invalid={tooLong || undefined}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
      />
      {tooLong && (
        <p role="alert" className="mt-1.5 text-xs text-destructive">
          Names can be up to {MAX} characters.
        </p>
      )}
      <DialogFooter>
        <ObButton type="button" variant="ghost" onClick={() => onSave(null)}>
          Use folder name
        </ObButton>
        <ObButton type="button" variant="outline" onClick={onCancel}>
          Cancel
        </ObButton>
        <ObButton type="submit" disabled={tooLong}>
          Save
        </ObButton>
      </DialogFooter>
    </form>
  );
}
