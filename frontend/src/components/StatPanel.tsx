import { SectionHeader } from "@/components/SectionHeader";
import { cn } from "@/lib/utils";

/** What the last cell spans so that it closes its row, by how many cells that row holds. */
const LAST_SPAN: Record<number, string> = { 1: "col-span-full", 2: "col-span-2" };

/**
 * How `count` cells share the panel: one row while its own width has room for them all, else
 * rows of two or three. Up to three cells always fit one row.
 */
function layout(count: number) {
  if (count <= 3) return { grid: "grid-flow-col auto-cols-fr", last: "" };
  if (count === 4)
    return {
      grid: "grid-cols-2 @2xl:grid-flow-col @2xl:grid-cols-none @2xl:auto-cols-fr",
      last: "",
    };
  const span = LAST_SPAN[count % 3];
  return {
    grid: "grid-cols-3 @4xl:grid-flow-col @4xl:grid-cols-none @4xl:auto-cols-fr",
    last: span ? `${span} @4xl:col-span-1` : "",
  };
}

/**
 * Summary-stat strip: one seamless bordered box split into equal cells, each a
 * `SectionHeader` label above a big tabular-nums number, in one row or, where the box is
 * too narrow for that, several. `accent` tints a value with the theme accent.
 */
export function StatPanel({
  stats,
  className = "",
}: {
  stats: { label: string; value: string; accent?: boolean }[];
  className?: string;
}) {
  const { grid, last } = layout(stats.length);
  return (
    <div className={cn("@container", className)}>
      <div className="overflow-hidden rounded-[0.4rem] border border-border">
        {/* Each cell draws its own left and top line; the outermost are pulled under the box. */}
        <div className={cn("-ml-px -mt-px grid", grid)}>
          {stats.map(({ label, value, accent }, i) => (
            <div
              key={label}
              className={cn(
                "@container border-l border-t border-border",
                i === stats.length - 1 && last,
              )}
            >
              <div className="px-3 py-4 md:py-5 md:@[11rem]:px-7">
                <SectionHeader className="mb-2">{label}</SectionHeader>
                <p
                  className={cn(
                    "text-lg md:text-2xl font-bold font-mono tabular-nums tracking-tight wrap-break-word",
                    accent && "text-primary",
                  )}
                >
                  {value}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
