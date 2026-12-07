import { VirtualizedGrid, type VirtualizedGridProps } from "@/components/VirtualizedGrid";
import { useScrollParent } from "@/hooks/useScrollParent";

/**
 * A virtualised grid or list that sits in the flow of whatever already scrolls (the page, a
 * dialog's box): it takes its natural height and owns no scroller. For a list that is one part
 * of a page; the main grid of a file page is a `PageGrid`.
 */
export function FlowGrid<T>(
  props: Omit<VirtualizedGridProps<T>, "scrollElement" | "maxHeight" | "resetKey">,
) {
  const [scroller, ref] = useScrollParent();
  return (
    <div ref={ref}>
      <VirtualizedGrid {...props} scrollElement={scroller} />
    </div>
  );
}
