import { FitDialogContent } from "@/components/FitDialogContent";
import { Dialog, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DiskFolderPicker } from "@/components/folder-picker/DiskFolderPicker";

export function OrganizeFolderPicker({
  open,
  onOpenChange,
  onSelect,
  title = "Choose a folder to organize",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (path: string) => void;
  title?: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <FitDialogContent onClose={() => onOpenChange(false)}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <DiskFolderPicker
          onSelect={(path) => {
            onOpenChange(false);
            onSelect(path);
          }}
          onClose={() => onOpenChange(false)}
        />
      </FitDialogContent>
    </Dialog>
  );
}
