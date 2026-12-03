import { describe, expect, it } from "vitest";
import { cn } from "./utils";

describe("cn", () => {
  it("lets a custom micro size override a default size", () => {
    expect(cn("text-xs", "text-3xs")).toBe("text-3xs");
    expect(cn("text-3xs", "text-sm")).toBe("text-sm");
  });

  it("lets a later utility override an earlier one in the same group", () => {
    expect(cn("px-2", "px-4")).toBe("px-4");
  });

  it("lets a caller override a safe-area utility like the plain one it replaces", () => {
    expect(cn("pt-safe-4", "pt-8")).toBe("pt-8");
    expect(cn("pb-safe-4", "p-0")).toBe("p-0");
    expect(cn("pl-safe-4 pr-safe-4", "px-2")).toBe("px-2");
    expect(cn("px-safe-4", "px-safe-0")).toBe("px-safe-0");
    expect(cn("mx-4", "mx-safe-4")).toBe("mx-safe-4");
    expect(cn("inset-x-safe-4", "inset-x-auto")).toBe("inset-x-auto");
  });

  it("keeps a safe-area side beside the padding it refines, and across variants", () => {
    expect(cn("p-4", "pt-safe-4")).toBe("p-4 pt-safe-4");
    expect(cn("pb-2", "md:pb-safe-2")).toBe("pb-2 md:pb-safe-2");
  });

  it("keeps a micro size alongside a text colour", () => {
    expect(cn("text-2xs", "text-muted-foreground")).toBe("text-2xs text-muted-foreground");
  });
});
