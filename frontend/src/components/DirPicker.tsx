import { useEffect, useRef, useState } from "react";
import { Loader2, ArrowLeft, Folder, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TapHint } from "@/components/TapHint";
import { Input } from "@/components/ui/input";
import { FlowGrid } from "@/components/FlowGrid";
import { api } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";
import { isEnter } from "@/lib/enterKey";

interface DirPickerProps {
  onSelect: (path: string) => void;
  onClose: () => void;
  initialPath?: string;
  /** A library root: the picker can't leave it, and lists only folders a scan reads. */
  root?: string;
}

export function DirPicker({ onSelect, onClose, initialPath = "/media", root }: DirPickerProps) {
  const [currentPath, setCurrentPath] = useState(initialPath);
  const [dirs, setDirs] = useState<string[]>([]);
  const [parent, setParent] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [manualPath, setManualPath] = useState("");

  const alive = useRef(true);

  /** `nearest` retries the parent folders until one exists, for a start that may be gone. */
  const browse = async (start: string, nearest = false) => {
    setLoading(true);
    setError("");
    let path = start;
    try {
      for (;;) {
        try {
          const res = await api.fsBrowse(path, root !== undefined);
          if (!alive.current) return;
          if (root && res.path !== root && !res.path.startsWith(`${root.replace(/\/$/, "")}/`)) {
            setError(`Pick a folder inside ${root}`);
            return;
          }
          setCurrentPath(res.path);
          setDirs(res.dirs);
          setParent(res.parent);
          setManualPath("");
          return;
        } catch (e: unknown) {
          const up = path.replace(/\/[^/]*\/*$/, "") || "/";
          if (!nearest || up === path) throw e;
          path = up;
        }
      }
    } catch (e: unknown) {
      if (alive.current) setError(getErrorMessage(e, "Cannot open directory"));
    } finally {
      if (alive.current) setLoading(false);
    }
  };

  useEffect(() => {
    alive.current = true;
    // Browse is async and calls setState in callback
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void browse(initialPath, true);
    return () => {
      alive.current = false;
    };
    // Browses once on mount; a later `initialPath` change must not reset the user's place.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleManualGo = () => {
    if (manualPath.trim()) void browse(manualPath.trim());
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="touch-target h-7 w-7 shrink-0"
          disabled={!parent || currentPath === root || loading}
          aria-label="Parent folder"
          onClick={() => parent && browse(parent)}
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <TapHint content={currentPath}>
          <span
            className="text-sm font-mono text-muted-foreground truncate flex-1"
            title={currentPath}
          >
            {currentPath}
          </span>
        </TapHint>
      </div>

      <div className="border border-border rounded-md overflow-hidden">
        {/* Off desktop the list takes what the screen has left after the rest of its dialog. */}
        <div className="max-h-48 overflow-y-auto max-md:max-h-[max(12rem,calc(var(--dialog-max-h)-20rem))]">
          {loading && (
            <div className="flex justify-center py-6">
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            </div>
          )}
          {!loading && error && <p className="text-xs text-destructive px-3 py-2">{error}</p>}
          {!loading && !error && dirs.length === 0 && (
            <p className="text-xs text-muted-foreground px-3 py-2">No subdirectories</p>
          )}
          {!loading && dirs.length > 0 && (
            <FlowGrid
              mode="list"
              dynamicHeight
              items={dirs}
              getKey={(d) => d}
              itemHeight={32}
              renderItem={(d) => (
                <button
                  type="button"
                  onClick={() => browse(`${currentPath}/${d}`)}
                  className="w-full flex items-center gap-2 px-3 py-1.5 text-sm hover:bg-muted/50 transition-colors text-left pointer-coarse:min-h-11"
                >
                  <Folder className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                  <span className="min-w-0 truncate" title={d}>
                    {d}
                  </span>
                  <ChevronRight className="h-3.5 w-3.5 text-muted-foreground ml-auto shrink-0" />
                </button>
              )}
            />
          )}
        </div>
      </div>

      <div className="flex gap-2">
        <Input
          placeholder="Or type a path…"
          value={manualPath}
          onChange={(e) => setManualPath(e.target.value)}
          onKeyDown={(e) => {
            if (isEnter(e)) {
              e.preventDefault();
              handleManualGo();
            }
          }}
          className="text-sm font-mono pointer-coarse:h-11"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleManualGo}
          disabled={!manualPath.trim() || loading}
          className="pointer-coarse:h-11"
        >
          Go
        </Button>
      </div>

      <div className="flex justify-end gap-2 pt-1">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onClose}
          className="pointer-coarse:h-11"
        >
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          onClick={() => onSelect(currentPath)}
          className="max-w-[50%] min-w-0 pointer-coarse:h-11"
        >
          <span className="truncate min-w-0">Select "{currentPath.split("/").pop() || "/"}"</span>
        </Button>
      </div>
    </div>
  );
}
