import { RootPicker } from "@/components/observatory/RootPicker";
import { useLibraryActions } from "@/hooks/observatory/useLibraryActions";

/** The folder picker that adds a library (first run, "+ Add library"); closes once it is added. */
export function AddLibraryPicker({
  open,
  onOpenChange,
  title,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
}) {
  const { add, addError, resetAdd, pending } = useLibraryActions();
  return (
    <RootPicker
      open={open}
      title={title}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) resetAdd();
      }}
      pending={pending}
      error={addError}
      onSubmit={(path) => {
        // A refusal is shown by the picker (`addError`), so the rejection needs no second handler.
        add(path).then(
          () => onOpenChange(false),
          () => {},
        );
      }}
    />
  );
}
