import { Loader2 } from "lucide-react";
import { FolderPicker } from "@/components/folder-picker/FolderPicker";
import { Button } from "@/components/ui/button";
import { useDiskFolders } from "@/hooks/useDiskFolders";

interface DiskFolderPickerProps {
  onSelect: (path: string) => void;
  onClose: () => void;
  initialPath?: string;
  /** A library root: the picker can't leave it, and lists only folders a scan reads. */
  root?: string;
}

/** Picks a folder on the server's disk. */
export function DiskFolderPicker({ onSelect, onClose, initialPath, root }: DiskFolderPickerProps) {
  const { startError, value, chosen, picker } = useDiskFolders(initialPath || "/media", root);

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {value === null ? (
        <div className="flex h-64 items-center justify-center">
          {startError ? (
            <p className="text-sm text-destructive wrap-anywhere">{startError}</p>
          ) : (
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Loading" />
          )}
        </div>
      ) : (
        <FolderPicker label="Folders" value={value} {...picker} />
      )}
      <div className="flex justify-end gap-2 pt-1">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onClose}
          className="pointer-coarse:h-11"
        >
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={chosen === undefined}
          onClick={() => chosen !== undefined && onSelect(chosen)}
          className="max-w-[50%] min-w-0 pointer-coarse:h-11"
        >
          <span className="min-w-0 truncate">
            Select{value !== null && ` "${value.split("/").pop() || "/"}"`}
          </span>
        </Button>
      </div>
    </div>
  );
}
