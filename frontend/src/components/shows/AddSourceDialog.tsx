import { useState } from "react";
import { Loader2 } from "lucide-react";
import { ChoiceGroup } from "@/components/ChoiceGroup";
import { ToolbarSearch } from "@/components/DataToolbar";
import { FitDialogContent } from "@/components/FitDialogContent";
import { VideoPicker } from "@/components/shows/VideoPicker";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { getErrorMessage } from "@/lib/api/client";
import {
  buildSourcePayloads,
  choicesReady,
  lowestFreeSeason,
  seasonsClash,
  type SeasonsChoice,
  type SourceChoices,
} from "@/lib/showSources";
import type {
  FirstSyncMode,
  NewSourcePayload,
  PlaylistRef,
  ShowProbe,
  ShowVideo,
} from "@/types/shows";

const LABEL = "text-xs font-medium uppercase tracking-widest text-muted-foreground";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  busy: boolean;
  onProbe: (url: string) => Promise<ShowProbe>;
  onListVideos: (url: string, shorts: boolean, live: boolean) => Promise<ShowVideo[]>;
  /** `titles` maps each source's link to the name to show a person. */
  onSubmit: (sources: NewSourcePayload[], titles: Record<string, string>) => void;
  /** Fixed season numbers the show already uses, saved sources of this session included. */
  usedSeasons: number[];
  /** Links saved in this session, left out of the clash check. */
  saved: string[];
}

/** Add a channel or playlist to a show. The page owns every request; the form owns its choices. */
export function AddSourceDialog({ open, onOpenChange, ...rest }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <FitDialogContent onClose={() => onOpenChange(false)} className="sm:max-w-xl">
        <AddSourceForm onCancel={() => onOpenChange(false)} {...rest} />
      </FitDialogContent>
    </Dialog>
  );
}

function PlaylistRows({
  playlists,
  picked,
  seasons,
  showSeasons,
  onToggle,
  onSeason,
}: {
  playlists: PlaylistRef[];
  picked: string[];
  seasons: Record<string, string>;
  showSeasons: boolean;
  onToggle: (id: string) => void;
  onSeason: (id: string, value: string) => void;
}) {
  const [search, setSearch] = useState("");
  const needle = search.trim().toLowerCase();
  const shown = playlists.filter((p) => !needle || p.title.toLowerCase().includes(needle));
  const hiddenTicks = picked.filter((id) => !shown.some((p) => p.id === id)).length;

  return (
    <div className="space-y-2">
      <p className={LABEL}>Playlists to use</p>
      <ToolbarSearch
        value={search}
        onChange={setSearch}
        placeholder="Search playlists…"
        className="w-full"
      />
      <p className="text-xs tabular-nums text-muted-foreground">
        {shown.length} of {playlists.length} shown · {picked.length} ticked
        {hiddenTicks > 0 && ` (${hiddenTicks} hidden)`}
      </p>
      <ul className="max-h-52 divide-y divide-border/50 overflow-y-auto rounded-md border border-border">
        {shown.map((p) => {
          const on = picked.includes(p.id);
          return (
            <li
              key={p.id}
              className="flex min-w-0 items-center gap-3 px-3 py-2 pointer-coarse:min-h-11"
            >
              <label className="flex min-w-0 flex-1 items-center gap-3 text-sm">
                <Checkbox
                  checked={on}
                  onCheckedChange={() => onToggle(p.id)}
                  aria-label={p.title}
                  className="touch-target"
                />
                <span className="min-w-0 truncate">{p.title}</span>
              </label>
              {on && showSeasons && (
                <label className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                  Season
                  <Input
                    type="number"
                    min={1}
                    max={999}
                    inputMode="numeric"
                    aria-label={`Season for ${p.title}`}
                    value={seasons[p.id] ?? ""}
                    onChange={(e) => onSeason(p.id, e.target.value)}
                    className="h-8 w-16 text-base tabular-nums md:text-sm pointer-coarse:h-11"
                  />
                </label>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function FirstSyncField({
  url,
  shorts,
  live,
  onListVideos,
  mode,
  onMode,
  count,
  onCount,
  start,
  onStart,
}: {
  url: string;
  shorts: boolean;
  live: boolean;
  onListVideos: Props["onListVideos"];
  mode: FirstSyncMode;
  onMode: (mode: FirstSyncMode) => void;
  count: string;
  onCount: (count: string) => void;
  start: ShowVideo | null;
  onStart: (video: ShowVideo) => void;
}) {
  const [videos, setVideos] = useState<ShowVideo[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);

  const openPicker = async () => {
    setPicking(true);
    if (videos) return;
    setLoading(true);
    setError(null);
    try {
      setVideos(await onListVideos(url, shorts, live));
    } catch (e) {
      setError(getErrorMessage(e, "The videos could not be listed"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-1.5">
      <p className={LABEL}>First sync</p>
      <div className="flex flex-wrap items-center gap-2">
        <ChoiceGroup
          label="First sync"
          value={mode}
          onChange={onMode}
          options={[
            { value: "all", label: "Everything" },
            { value: "latest", label: "Latest" },
            { value: "from_video", label: "Start at a chosen video" },
          ]}
        />
        {mode === "latest" && (
          <Input
            type="number"
            min={1}
            inputMode="numeric"
            aria-label="How many of the latest videos"
            value={count}
            onChange={(e) => onCount(e.target.value)}
            className="h-8 w-20 text-base tabular-nums md:text-sm pointer-coarse:h-11"
          />
        )}
      </div>
      {mode === "from_video" && (
        <div className="space-y-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="max-w-full pointer-coarse:h-11"
            onClick={() => void openPicker()}
          >
            <span className="truncate">
              {start ? (start.title ?? start.video_id) : "Pick a video…"}
            </span>
          </Button>
          {picking && (
            <VideoPicker
              videos={videos}
              loading={loading}
              error={error}
              value={start?.video_id ?? null}
              onPick={(v) => {
                onStart(v);
                setPicking(false);
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}

function LinkField({
  onProbe,
  onFound,
  onFail,
}: {
  onProbe: Props["onProbe"];
  onFound: (probe: ShowProbe, url: string) => void;
  onFail: () => void;
}) {
  const [url, setUrl] = useState("");
  const [probing, setProbing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lookUp = async () => {
    const wanted = url.trim();
    if (!wanted) return;
    setProbing(true);
    setError(null);
    try {
      onFound(await onProbe(wanted), wanted);
    } catch (e) {
      onFail();
      setError(getErrorMessage(e, "That link could not be read"));
    } finally {
      setProbing(false);
    }
  };

  return (
    <form
      className="space-y-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        void lookUp();
      }}
    >
      <label htmlFor="source-url" className={LABEL}>
        Link
      </label>
      <div className="flex gap-2">
        <Input
          id="source-url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="youtube.com/@name"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className="min-w-0 flex-1 text-base md:text-sm pointer-coarse:h-11"
        />
        <Button
          type="submit"
          variant="outline"
          disabled={probing || !url.trim()}
          className="shrink-0 pointer-coarse:h-11"
        >
          {probing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Look up
        </Button>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </form>
  );
}

function AddSourceForm({
  onCancel,
  busy,
  onProbe,
  onListVideos,
  onSubmit,
  usedSeasons,
  saved,
}: Omit<Props, "open" | "onOpenChange"> & { onCancel: () => void }) {
  const [probe, setProbe] = useState<ShowProbe | null>(null);
  const [probeUrl, setProbeUrl] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [seasons, setSeasons] = useState<Record<string, string>>({});
  const [outside, setOutside] = useState(false);
  const [seasonsChoice, setSeasonsChoice] = useState<SeasonsChoice>("playlist");
  const [firstSync, setFirstSync] = useState<FirstSyncMode>("all");
  const [latestCount, setLatestCount] = useState("50");
  const [startVideo, setStartVideo] = useState<ShowVideo | null>(null);
  const [hold, setHold] = useState(false);
  const [shorts, setShorts] = useState(false);
  const [live, setLive] = useState(false);

  const found = (result: ShowProbe, wanted: string) => {
    setProbe(result);
    setProbeUrl(wanted);
    setPicked([]);
    setSeasons({});
    setOutside(false);
    setStartVideo(null);
  };

  const toggle = (id: string) => {
    if (picked.includes(id)) {
      setPicked(picked.filter((p) => p !== id));
      return;
    }
    const taken = [...usedSeasons, ...picked.map((p) => Number(seasons[p]))];
    const typed = seasons[id];
    const keep = typed !== undefined && !taken.includes(Number(typed));
    setSeasons((s) => ({ ...s, [id]: keep ? typed : String(lowestFreeSeason(taken)) }));
    setPicked([...picked, id]);
  };

  const hasPlaylists = (probe?.playlists.length ?? 0) > 0;
  const choices: SourceChoices | null = probe && {
    url: probeUrl,
    probe,
    picked,
    seasons,
    outside,
    seasonsChoice,
    firstSync,
    latestCount,
    startVideo: startVideo?.video_id ?? null,
    hold,
    shorts,
    live,
    usedSeasons,
    saved,
  };
  const clash = !!choices && seasonsClash(choices);
  const canSubmit = !!choices && choicesReady(choices) && !busy;

  const kindLabel = probe?.kind === "playlist" ? "Playlist" : "Channel";

  return (
    <div className="space-y-4">
      <DialogHeader>
        <DialogTitle>Add source</DialogTitle>
        <p className="text-sm text-muted-foreground">
          A channel or a playlist. You can add more later.
        </p>
      </DialogHeader>

      <LinkField onProbe={onProbe} onFound={found} onFail={() => setProbe(null)} />

      {probe && (
        <>
          <p className="min-w-0 truncate text-sm">
            <span className="font-medium">{probe.title}</span>
            <span className="text-muted-foreground"> · {kindLabel}</span>
          </p>

          {hasPlaylists && (
            <>
              <PlaylistRows
                playlists={probe.playlists}
                picked={picked}
                seasons={seasons}
                showSeasons={seasonsChoice === "playlist"}
                onToggle={toggle}
                onSeason={(id, value) => setSeasons((s) => ({ ...s, [id]: value }))}
              />
              <label className="flex items-center gap-3 text-sm pointer-coarse:min-h-11">
                <Checkbox
                  checked={outside}
                  onCheckedChange={(v) => setOutside(v === true)}
                  className="touch-target"
                />
                Also take videos outside these playlists
              </label>
            </>
          )}

          {clash && (
            <p role="alert" className="text-xs text-destructive">
              Two playlists share a season, or a season is already used in this show.
            </p>
          )}

          <div className="space-y-1.5">
            <p className={LABEL}>Seasons</p>
            <ChoiceGroup
              label="Seasons"
              value={seasonsChoice}
              onChange={setSeasonsChoice}
              options={[
                {
                  value: "playlist",
                  label:
                    probe.kind === "channel" && hasPlaylists ? "One per playlist" : "One season",
                },
                { value: "uploader", label: "By uploader" },
                { value: "year", label: "By upload year" },
                { value: "cuts", label: "Split at videos I pick" },
              ]}
            />
          </div>

          <FirstSyncField
            key={`${probeUrl}|${shorts}|${live}`}
            url={probeUrl}
            shorts={shorts}
            live={live}
            onListVideos={onListVideos}
            mode={firstSync}
            onMode={setFirstSync}
            count={latestCount}
            onCount={setLatestCount}
            start={startVideo}
            onStart={setStartVideo}
          />

          <div className="space-y-1.5">
            <p className={LABEL}>New videos</p>
            <ChoiceGroup
              label="New videos"
              value={hold}
              onChange={setHold}
              options={[
                { value: false, label: "File directly" },
                { value: true, label: "Hold for review" },
              ]}
            />
          </div>

          {probe.supports_sections && (
            <div className="flex flex-wrap gap-x-6 gap-y-1">
              <label className="flex items-center gap-2 text-sm pointer-coarse:min-h-11">
                <Checkbox
                  checked={shorts}
                  onCheckedChange={(v) => setShorts(v === true)}
                  className="touch-target"
                />
                Shorts
              </label>
              <label className="flex items-center gap-2 text-sm pointer-coarse:min-h-11">
                <Checkbox
                  checked={live}
                  onCheckedChange={(v) => setLive(v === true)}
                  className="touch-target"
                />
                Live streams
              </label>
            </div>
          )}
        </>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" className="pointer-coarse:h-11" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          type="button"
          disabled={!canSubmit}
          className="pointer-coarse:h-11"
          onClick={() => {
            if (!choices || !probe) return;
            const titles = Object.fromEntries([
              ...probe.playlists.map((p) => [p.url, p.title]),
              [probeUrl, probe.title],
            ]);
            onSubmit(buildSourcePayloads(choices), titles);
          }}
        >
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Add source
        </Button>
      </DialogFooter>
    </div>
  );
}
