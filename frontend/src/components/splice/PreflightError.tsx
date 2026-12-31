import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

export function PreflightError({
  error,
  outputDir,
  onOutputDirChange,
}: {
  error: string | null;
  /** The folder the user chose; null is the default. */
  outputDir: string | null;
  onOutputDirChange: (path: string | null) => void;
}) {
  if (!error) return null;
  return (
    <Alert variant="destructive">
      <AlertTitle>Can&apos;t merge these files</AlertTitle>
      <AlertDescription>
        {error}
        {outputDir !== null && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => onOutputDirChange(null)}
            className="mt-2 pointer-coarse:h-11"
          >
            Use default folder
          </Button>
        )}
      </AlertDescription>
    </Alert>
  );
}
