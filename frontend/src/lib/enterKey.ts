interface KeyPress {
  key: string;
  keyCode: number;
  isComposing?: boolean;
  nativeEvent?: { isComposing?: boolean };
}

/** Enter meant for the app, not the one that confirms an IME composition. */
export function isEnter(e: KeyPress): boolean {
  // Safari ends the composition before this keydown, so only keyCode 229 gives it away.
  return e.key === "Enter" && e.keyCode !== 229 && !(e.isComposing || e.nativeEvent?.isComposing);
}
