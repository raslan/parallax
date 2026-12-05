// The padding and matching negative margin widen the hit area on touch screens without moving
// anything: the toolbar these sit in has no width to spare on a phone.
const LINK =
  "text-xs text-muted-foreground/60 hover:text-foreground transition-colors underline underline-offset-2 pointer-coarse:-mx-1.5 pointer-coarse:h-11 pointer-coarse:px-1.5";

/** The toolbar's "All" and "None" selection links. */
export function SelectAllNone({ onAll, onNone }: { onAll: () => void; onNone: () => void }) {
  return (
    <>
      <button type="button" onClick={onAll} className={LINK}>
        All
      </button>
      <button type="button" onClick={onNone} className={LINK}>
        None
      </button>
    </>
  );
}
