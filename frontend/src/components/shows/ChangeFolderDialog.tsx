import { useState } from "react";
import { Loader2 } from "lucide-react";
import { ChoiceGroup } from "@/components/ChoiceGroup";
import { DiskFolderPicker } from "@/components/folder-picker/DiskFolderPicker";
import { FitDialogContent } from "@/components/FitDialogContent";
import { Button } from "@/components/ui/button";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatSize } from "@/lib/format";
import type { ShowFolderChange } from "@/types/shows";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function Names({ label, names, total }: { label: string; names: string[]; total: number }) {
  return (
    <ul aria-label={label} className="max-h-32 space-y-0.5 overflow-y-auto font-mono text-xs">
      {names.map((n) => (
        <li key={n} className="break-all">
          {n}
        </li>
      ))}
      {total > names.length && <li className="font-sans">and {total - names.length} more</li>}
    </ul>
  );
}

function MoveFacts({ change: c }: { change: ShowFolderChange }) {
  if (c.files === 0) return <p>The show has no files yet, so only its folder changes.</p>;
  return (
    <>
      <p>
        {plural(c.files, "file")} ({formatSize(c.size)}) {c.files === 1 ? "moves" : "move"} there.{" "}
        {c.same_drive
          ? "It is the same drive, so no space is needed."
          : `It is another drive with ${formatSize(c.free)} free. The files are copied and each copy is checked before anything is removed.`}
      </p>
      {c.untracked_files > 0 && (
        <>
          <p>
            {c.untracked_files === 1
              ? "1 of them was not added by Parallax. It moves too:"
              : `${c.untracked_files} of them were not added by Parallax. They move too:`}
          </p>
          <Names label="Your own files" names={c.untracked} total={c.untracked_files} />
        </>
      )}
      <p>If anything goes wrong, everything goes back to where it was.</p>
    </>
  );
}

function FoundFacts({ change: c }: { change: ShowFolderChange }) {
  const gone = c.episodes - c.found;
  return (
    <>
      {c.episodes === 0 && <p>The show has no episodes yet, so only its folder changes.</p>}
      {c.episodes > 0 && gone === 0 && (
        <p>
          {c.episodes === 1 ? "Its episode was" : `All ${c.episodes} episodes were`} found there.
        </p>
      )}
      {gone > 0 && (
        <div role="alert" className="space-y-2 rounded border border-amber-500/50 p-3">
          <p className="font-medium text-amber-500">
            {c.found === 0
              ? `None of the ${plural(c.episodes, "episode")} was found there.`
              : `Only ${c.found} of ${plural(c.episodes, "episode")} were found there.`}
          </p>
          <p>These show as missing until their files are in the new folder:</p>
          <Names label="Episodes not found" names={c.missing} total={gone} />
        </div>
      )}
      {c.files > 0 && (
        <p>
          {plural(c.files, "file")} ({formatSize(c.size)}) {c.files === 1 ? "is" : "are"} still in
          the old folder and {c.files === 1 ? "stays" : "stay"} there. Parallax leaves that folder
          alone from now on.
        </p>
      )}
      {c.untracked_files > 0 && (
        <>
          <p>{plural(c.untracked_files, "file")} there not added by Parallax:</p>
          <Names label="Your own files" names={c.untracked} total={c.untracked_files} />
        </>
      )}
    </>
  );
}

function Path({ label, path }: { label: string; path: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-all font-mono text-sm">{path}</dd>
    </div>
  );
}

function Facts({
  move,
  preview,
  problem,
}: {
  move: boolean;
  preview: ShowFolderChange | undefined;
  problem: string | null | undefined;
}) {
  let body = <p>Checking the folders…</p>;
  if (problem) {
    body = (
      <p role="alert" className="text-destructive">
        {problem}
      </p>
    );
  } else if (preview) {
    body = move ? <MoveFacts change={preview} /> : <FoundFacts change={preview} />;
  }
  return <div className="space-y-2 text-sm text-muted-foreground wrap-anywhere">{body}</div>;
}

/** Picks a show's new base folder, says what the change would do, and asks before doing it. */
export function ChangeFolderDialog({
  open,
  folder,
  baseDir,
  move,
  preview,
  previewError,
  pending,
  onBaseDir,
  onMove,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  /** The show's folder now. */
  folder: string;
  /** Null until one is picked. */
  baseDir: string | null;
  move: boolean;
  /** Undefined while the folder is being checked, which blocks confirming. */
  preview: ShowFolderChange | undefined;
  previewError: string | null;
  pending: boolean;
  onBaseDir: (path: string) => void;
  onMove: (move: boolean) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const [repicking, setRepicking] = useState(false);
  const picking = baseDir === null || repicking;
  const problem = previewError ?? preview?.refusal;
  const cancel = () => {
    setRepicking(false);
    onCancel();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && cancel()}>
      <FitDialogContent onClose={cancel}>
        <DialogHeader>
          <DialogTitle>Change the show&apos;s folder</DialogTitle>
          <p className="text-sm text-muted-foreground">
            {picking
              ? "Pick the new base folder. The show's own folder goes inside it."
              : "Nothing changes until you confirm."}
          </p>
        </DialogHeader>
        {picking ? (
          <DiskFolderPicker
            initialPath={baseDir ?? (folder.replace(/\/[^/]+\/?$/, "") || "/")}
            onSelect={(p) => {
              onBaseDir(p);
              setRepicking(false);
            }}
            onClose={() => (baseDir === null ? cancel() : setRepicking(false))}
          />
        ) : (
          <div className="space-y-4">
            <dl className="space-y-2">
              <Path label="Folder now" path={preview?.old_folder ?? folder} />
              <Path label="New folder" path={preview?.new_folder ?? "…"} />
            </dl>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="pointer-coarse:h-11"
              onClick={() => setRepicking(true)}
            >
              Pick another base folder
            </Button>
            <ChoiceGroup
              label="What to do with the files"
              value={move}
              onChange={onMove}
              options={[
                { value: true, label: "Move the files there" },
                { value: false, label: "The files are already there" },
              ]}
            />
            <Facts move={move} preview={preview} problem={problem} />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="pointer-coarse:h-11"
                onClick={cancel}
              >
                Cancel
              </Button>
              <Button
                type="button"
                className="pointer-coarse:h-11"
                disabled={pending || !preview || !!problem}
                onClick={onConfirm}
              >
                {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {move ? "Move the show" : "Use this folder"}
              </Button>
            </DialogFooter>
          </div>
        )}
      </FitDialogContent>
    </Dialog>
  );
}
