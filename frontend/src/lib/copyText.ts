/** Copy text. A page served over plain http has no `navigator.clipboard`, so it falls back. */
export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard) return navigator.clipboard.writeText(text);
  const back = document.activeElement;
  const box = document.createElement("textarea");
  box.value = text;
  box.readOnly = true;
  box.style.position = "fixed";
  box.style.opacity = "0";
  // Inside the open dialog, whose focus trap would otherwise take the focus back.
  (back?.closest("[role='dialog']") ?? document.body).append(box);
  box.focus({ preventScroll: true });
  box.select();
  const copied = document.execCommand("copy");
  box.remove();
  if (back instanceof HTMLElement) back.focus({ preventScroll: true });
  if (!copied) throw new Error("Copying is not allowed here");
}
