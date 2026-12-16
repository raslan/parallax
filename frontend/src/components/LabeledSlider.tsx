import { useLayoutEffect, useRef } from "react";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";

/**
 * The shared `Slider` with an accessible name and value text on its thumb. The primitive has no
 * prop for either (and is not edited), so they are set on the thumb element, which keeps its own
 * `role="slider"`, `aria-valuenow` and arrow, Home, End and Page keys.
 */
export function LabeledSlider({
  label,
  valueText,
  value,
  onChange,
  className,
  ...props
}: Omit<
  React.ComponentProps<typeof Slider>,
  "ref" | "value" | "defaultValue" | "onValueChange" | "onChange"
> & {
  label: string;
  valueText?: string;
  value: number;
  onChange: (value: number) => void;
}) {
  const root = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const thumb = root.current?.querySelector<HTMLElement>('[role="slider"]');
    if (!thumb) return;
    thumb.setAttribute("aria-label", label);
    if (valueText) thumb.setAttribute("aria-valuetext", valueText);
    else thumb.removeAttribute("aria-valuetext");
  }, [label, valueText, value]);

  return (
    <Slider
      {...props}
      ref={root}
      value={[value]}
      onValueChange={([v]) => {
        if (v !== undefined) onChange(v);
      }}
      className={cn("touch-target", className)}
    />
  );
}
