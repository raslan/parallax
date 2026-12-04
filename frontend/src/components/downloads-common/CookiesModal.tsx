import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { useDropzone } from "react-dropzone";
import { FitDialogContent } from "@/components/FitDialogContent";
import { Dialog, DialogTitle } from "@/components/ui/dialog";

export function CookiesModal({
  open,
  value,
  onApply,
  onClear,
  onClose,
}: {
  open: boolean;
  value: string;
  onApply: (text: string) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (open) setDraft(value);
  }, [open, value]);

  // Read a dropped/chosen cookies file into the draft (the user still reviews and applies it).
  const {
    getRootProps,
    getInputProps,
    isDragActive,
    open: openPicker,
  } = useDropzone({
    noClick: true,
    noKeyboard: true,
    multiple: false,
    accept: { "text/plain": [".txt"] },
    onDrop: ([file]) => {
      if (file) void file.text().then(setDraft);
    },
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <FitDialogContent className="space-y-3 p-5">
        <div className="flex items-center justify-between">
          <DialogTitle className="text-sm">Paste cookies</DialogTitle>
          <button
            onClick={onClose}
            aria-label="Close"
            className="touch-target text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="text-xs text-muted-foreground">
          Paste cookies in Netscape format (exported via a browser extension like "Get
          cookies.txt"). Active for this session only — navigating away clears them.
        </p>
        <div {...getRootProps()} className="relative">
          <input {...getInputProps()} />
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={"# Netscape HTTP Cookie File\n.example.com\tTRUE\t/\tTRUE\t..."}
            rows={8}
            className="w-full rounded border border-input bg-muted/30 px-3 py-2 text-xs font-mono focus:outline-hidden focus:ring-1 focus:ring-ring resize-none placeholder:text-muted-foreground/30"
          />
          {isDragActive && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded border-2 border-dashed border-primary bg-primary/10 text-sm text-primary">
              Drop a cookies.txt file
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={openPicker}
          className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline pointer-coarse:min-h-11"
        >
          …or drop / choose a cookies.txt file
        </button>
        <div className="flex gap-2 justify-end pointer-coarse:*:min-h-11">
          {value && (
            <button
              onClick={() => {
                onClear();
                setDraft("");
                onClose();
              }}
              className="px-3 py-1.5 text-xs text-destructive border border-destructive/30 rounded hover:bg-destructive/10 transition-colors"
            >
              Clear cookies
            </button>
          )}
          <button
            onClick={onClose}
            className="px-3 py-1.5 text-xs border border-border rounded hover:bg-accent transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={() => {
              onApply(draft.trim());
              onClose();
            }}
            className="px-3 py-1.5 text-xs bg-primary text-primary-foreground rounded hover:bg-primary/90 transition-colors"
          >
            Apply
          </button>
        </div>
      </FitDialogContent>
    </Dialog>
  );
}
