import type { SortDir } from "@/components/FileSelectGrid";
import { SortDirButton } from "@/components/SortDir";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/**
 * Organize's sort control (folders and files, grid and list): a key `Select` plus a
 * direction arrow button, visually matching the inline Select + arrow on Cleanup.
 * Pairs with `useSort`: `onSort(key)` is its `toggleSort`, so picking a new key
 * applies that key's default direction and the arrow re-sorts on the current key
 * (which reverses it). Props-in/callbacks-out.
 */
export function SortSelect<K extends string>({
  label,
  options,
  value,
  dir,
  onSort,
}: {
  /** Accessible name of the key picker, e.g. "Sort files". */
  label: string;
  options: readonly { value: K; label: string }[];
  value: K;
  dir: SortDir;
  onSort: (key: K) => void;
}) {
  return (
    <div className="flex items-center gap-1">
      <Select
        value={value}
        onValueChange={(v) => {
          if (v !== value) onSort(v as K);
        }}
      >
        <SelectTrigger aria-label={label} className="h-8 w-36 text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <SortDirButton dir={dir} onToggle={() => onSort(value)} />
    </div>
  );
}
