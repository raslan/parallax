/** Everything that kept a sync from finishing, such as a source that could not be listed. */
export function SyncErrors({ errors }: { errors: string[] }) {
  if (errors.length === 0) return null;
  return (
    <ul role="alert" className="space-y-1 text-sm text-destructive">
      {errors.map((e) => (
        <li key={e} className="wrap-anywhere">
          {e}
        </li>
      ))}
    </ul>
  );
}
