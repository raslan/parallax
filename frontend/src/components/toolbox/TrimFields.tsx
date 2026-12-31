import { UnitInput } from "@/components/UnitInput";

/** The seconds to cut off each end. */
export function TrimFields({
  start,
  end,
  onChange,
}: {
  start: number;
  end: number;
  onChange: (patch: { trimStart?: number; trimEnd?: number }) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-4">
      <label className="flex items-center gap-2 text-sm">
        Start
        <UnitInput
          min={0}
          step={0.5}
          value={start}
          onChange={(e) => onChange({ trimStart: Math.max(0, Number(e.target.value)) })}
          unit="sec"
          className="w-28"
        />
      </label>
      <label className="flex items-center gap-2 text-sm">
        End
        <UnitInput
          min={0}
          step={0.5}
          value={end}
          onChange={(e) => onChange({ trimEnd: Math.max(0, Number(e.target.value)) })}
          unit="sec"
          className="w-28"
        />
      </label>
    </div>
  );
}
