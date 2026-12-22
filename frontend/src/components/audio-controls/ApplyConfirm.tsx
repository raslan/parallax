export function ApplyConfirm({ lines }: { lines: string[] }) {
  return (
    <div className="space-y-3">
      <ul className="space-y-1 text-foreground">
        {lines.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ul>
      <p>Files are changed in place. Removed and combined tracks cannot be brought back.</p>
    </div>
  );
}
