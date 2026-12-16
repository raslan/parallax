import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

const OpenerContext = React.createContext<Element | null>(null);

function Dialog({ open, ...props }: React.ComponentProps<typeof DialogPrimitive.Root>) {
  // Radix only returns focus to a Dialog.Trigger, and these are opened from state. Read it
  // during render: an autoFocus field takes focus before any effect runs.
  const [wasOpen, setWasOpen] = React.useState(false);
  const [opener, setOpener] = React.useState<Element | null>(null);
  if (Boolean(open) !== wasOpen) {
    setWasOpen(Boolean(open));
    if (open) setOpener(document.activeElement);
  }
  return (
    <OpenerContext.Provider value={opener}>
      <DialogPrimitive.Root open={open} {...props} />
    </OpenerContext.Provider>
  );
}

function DialogContent({
  className,
  children,
  onClose,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & { onClose?: () => void }) {
  const opener = React.useContext(OpenerContext);
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className={cn(
            "relative w-full max-w-lg min-w-0 break-words rounded-lg border bg-card p-6 shadow-lg",
            className,
          )}
          // The dialog takes focus, not its first field, which would raise a phone's keyboard.
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            const dialog = e.currentTarget as HTMLElement;
            if (!dialog.contains(document.activeElement)) dialog.focus();
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
          }}
          {...props}
        >
          {onClose && (
            <button
              type="button"
              aria-label="Close"
              onClick={onClose}
              className="absolute right-4 top-4 rounded-sm opacity-70 hover:opacity-100"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Overlay>
    </DialogPrimitive.Portal>
  );
}

function DialogHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex flex-col space-y-1.5 mb-4", className)} {...props} />;
}

function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title className={cn("text-lg font-semibold", className)} {...props} />;
}

function DialogFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex justify-end gap-2 mt-6", className)} {...props} />;
}

export { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter };
