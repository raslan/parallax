import { useId } from "react";
import { Switch } from "@/components/ui/switch";

export function KeepOriginalsToggle({
  checked,
  onChange,
  hint = "Move the source file to _originals/ before replacing it",
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  hint?: string;
}) {
  const id = useId();
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Switch id={id} checked={checked} onCheckedChange={onChange} className="touch-target" />
      <label htmlFor={id} className="shrink-0 cursor-pointer select-none text-sm">
        Keep originals
      </label>
      <span className="min-w-28 flex-1 text-2xs leading-tight text-muted-foreground/60">
        {hint}
      </span>
    </div>
  );
}
