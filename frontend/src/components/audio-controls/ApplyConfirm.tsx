export function ApplyConfirm({ lines, warnings }: { lines: string[]; warnings: string[] }) {
  return (
    <div className="space-y-3">
      <ul className="space-y-1 text-foreground">
        {lines.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ul>
      {warnings.length > 0 && (
        <ul className="space-y-1 text-orange-400">
          {warnings.map((warning, i) => (
            <li key={i}>{warning}</li>
          ))}
        </ul>
      )}
      <p>Files are changed in place. Removed and combined tracks cannot be brought back.</p>
    </div>
  );
}
