export function NavGroupHeading({ children }: { children: string }) {
  return (
    <p className="px-3 pb-1 pt-3 text-3xs font-medium uppercase tracking-widest text-muted-foreground first:pt-0">
      {children}
    </p>
  );
}
