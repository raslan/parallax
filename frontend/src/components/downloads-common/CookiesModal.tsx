import { useState } from "react";
import { X } from "lucide-react";
import { useDropzone } from "react-dropzone";
import { FitDialogContent } from "@/components/FitDialogContent";
import { Dialog, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";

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
  const [seen, setSeen] = useState({ open, value });
  if (seen.open !== open || seen.value !== value) {
    setSeen({ open, value });
    if (open) setDraft(value);
  }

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
          <Textarea
            aria-label="Cookies"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={"# Netscape HTTP Cookie File\n.example.com\tTRUE\t/\tTRUE\t..."}
            rows={8}
            className="text-xs font-mono resize-none"
          />
          {isDragActive && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded border-2 border-dashed border-primary bg-primary/10 text-sm text-primary">
              Drop a cookies.txt file
            </div>
          )}
        </div>
        <Button
          type="button"
          variant="link"
          size="sm"
          onClick={openPicker}
          className="px-0 pointer-coarse:h-11"
        >
          …or drop / choose a cookies.txt file
        </Button>
        <div className="flex gap-2 justify-end pointer-coarse:*:h-11">
          {value && (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => {
                onClear();
                setDraft("");
                onClose();
              }}
            >
              Clear cookies
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              onApply(draft.trim());
              onClose();
            }}
          >
            Apply
          </Button>
        </div>
      </FitDialogContent>
    </Dialog>
  );
}
