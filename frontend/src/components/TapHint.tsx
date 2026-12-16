import { isValidElement, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { Tip } from "@/components/Tip";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";

/**
 * What an element only says on hover (a cut-off name, an exact date, why a button is greyed),
 * reachable by a tap on a screen that has no hover. With a mouse the child is returned as it is
 * (its own `title` keeps working), or under a themed `Tip` with `tooltip`.
 *
 * Only for an element whose tap does nothing else: it takes the tap. Focus stays where it was,
 * so the keyboard behaves as before. A disabled button takes no tap, so it gets a wrapper that
 * does. With no `content` the child is untouched.
 */
export function TapHint({
  content,
  tooltip = false,
  children,
}: {
  content: ReactNode;
  tooltip?: boolean | Pick<ComponentProps<typeof Tip>, "side" | "className">;
  /** One element that takes `onClick` and `ref`. */
  children: ReactElement<{ disabled?: boolean; className?: string }>;
}) {
  const hoverless = useMediaQuery("(hover: none)");
  if (!content) return children;
  if (!hoverless) {
    if (!tooltip) return children;
    return (
      <Tip label={content} {...(tooltip === true ? {} : tooltip)}>
        {children}
      </Tip>
    );
  }
  const disabled = isValidElement(children) && children.props.disabled === true;
  return (
    <Popover>
      <PopoverTrigger
        asChild
        // The child is often text, which may not carry a button's attributes.
        type={undefined}
        aria-haspopup={undefined}
        aria-expanded={undefined}
        aria-controls={undefined}
        // A tap here is for reading: nothing around it should also act on it.
        onClick={(e) => e.stopPropagation()}
      >
        {disabled ? <span className="inline-flex *:grow">{children}</span> : children}
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="center"
        collisionPadding={8}
        onClick={(e) => e.stopPropagation()}
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => e.preventDefault()}
        className={cn(
          "max-h-(--radix-popover-content-available-height) w-max overflow-y-auto px-3 py-2 text-xs",
          "max-w-[min(20rem,var(--radix-popover-content-available-width))] wrap-anywhere",
        )}
      >
        {content}
      </PopoverContent>
    </Popover>
  );
}
