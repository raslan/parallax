import { useCallback, useRef, useState, type ReactNode } from "react";
import { ConfirmContext, type ConfirmFn, type ConfirmOptions } from "@/hooks/useConfirm";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { buttonVariants } from "@/components/ui/button-variants";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const resolverRef = useRef<((v: boolean) => void) | null>(null);

  const confirm = useCallback<ConfirmFn>((options) => {
    setAcknowledged(false);
    setOpts(options);
    return new Promise<boolean>((resolve) => {
      resolverRef.current = resolve;
    });
  }, []);

  const settle = (result: boolean) => {
    resolverRef.current?.(result);
    resolverRef.current = null;
    setOpts(null);
  };

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <AlertDialog open={opts !== null} onOpenChange={(open: boolean) => !open && settle(false)}>
        {/* A long file name in the text wraps instead of widening the dialog. */}
        <AlertDialogContent className="max-h-(--dialog-max-h) overflow-y-auto wrap-anywhere">
          <AlertDialogHeader>
            <AlertDialogTitle>{opts?.title ?? "Are you sure?"}</AlertDialogTitle>
            {typeof opts?.description === "string" || opts?.description == null ? (
              <AlertDialogDescription>{opts?.description}</AlertDialogDescription>
            ) : (
              // Rich content (lists, several paragraphs) can't sit inside a <p>.
              <AlertDialogDescription asChild>
                <div>{opts.description}</div>
              </AlertDialogDescription>
            )}
          </AlertDialogHeader>
          {opts?.acknowledge && (
            <label className="flex cursor-pointer items-center gap-2 rounded-md border bg-px-surface px-3 py-2.5 text-sm transition-colors duration-100 hover:border-primary/40">
              <Checkbox
                checked={acknowledged}
                onCheckedChange={(v) => setAcknowledged(v === true)}
                aria-label={opts.acknowledge}
              />
              <span>{opts.acknowledge}</span>
            </label>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel className="touch-target" onClick={() => settle(false)}>
              {opts?.cancelText ?? "Cancel"}
            </AlertDialogCancel>
            <AlertDialogAction
              className={cn(
                "touch-target",
                opts?.destructive && buttonVariants({ variant: "destructive" }),
              )}
              disabled={!!opts?.acknowledge && !acknowledged}
              onClick={() => settle(true)}
            >
              {opts?.confirmText ?? "Confirm"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </ConfirmContext.Provider>
  );
}
