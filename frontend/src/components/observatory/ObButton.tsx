import type { ComponentProps } from "react";
import { Button } from "@/components/ui/button";
import { OB_CONTROL } from "@/lib/observatoryControls";
import { cn } from "@/lib/utils";

export function ObButton({ className, ...props }: ComponentProps<typeof Button>) {
  return <Button {...props} className={cn(OB_CONTROL, className)} />;
}
