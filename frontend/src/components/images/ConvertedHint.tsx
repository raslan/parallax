import { TapHint } from "@/components/TapHint";

/** How many of the picked images are saved as another type. */
export function ConvertedHint({
  count,
  to,
  transparency,
}: {
  count: number;
  to: string;
  /** The new type has no transparency. */
  transparency: boolean;
}) {
  return (
    <TapHint
      tooltip
      content={`${count} of the selected images will be saved as ${to}${
        transparency ? " (transparent areas turn white)" : ""
      }`}
    >
      <span className="touch-target text-muted-foreground underline decoration-dotted underline-offset-4">
        {count.toLocaleString()} saved as {to}
      </span>
    </TapHint>
  );
}
