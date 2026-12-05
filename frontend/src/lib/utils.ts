import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge, validators } from "tailwind-merge";

const { isNumber } = validators;

// Teach twMerge the custom micro font sizes (`--text-2xs`/`--text-3xs` in index.css)
// so `cn("text-xs", "text-3xs")` resolves to the last one like any other size, and the
// safe-area utilities, each in the group of the plain utility it stands in for.
const twMerge = extendTailwindMerge({
  extend: {
    theme: { text: ["2xs", "3xs"] },
    classGroups: {
      pt: [{ "pt-safe": [isNumber] }],
      pb: [{ "pb-safe": [isNumber] }],
      pl: [{ "pl-safe": [isNumber] }],
      pr: [{ "pr-safe": [isNumber] }],
      px: [{ "px-safe": [isNumber] }],
      mx: [{ "mx-safe": [isNumber] }],
      "inset-x": [{ "inset-x-safe": [isNumber] }],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
