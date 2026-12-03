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
  min,
  max,
  step,
  onChange,
  className,
}: {
  label: string;
  /** Spoken value, e.g. "250 percent"; the plain number when omitted. */
  valueText?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  className?: string;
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
      ref={root}
      min={min}
      max={max}
      step={step}
      value={[value]}
      onValueChange={([v]) => {
        if (v !== undefined) onChange(v);
      }}
      className={cn("touch-target", className)}
    />
  );
}
