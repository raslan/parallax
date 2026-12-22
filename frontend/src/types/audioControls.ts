import type { AudioTrackInfo } from "@/types/organize";

/** One file's change for `POST /audio-controls/apply`. Tracks are numbered from 0 in file order. */
export interface TrackChangeBody {
  path: string;
  /** The details' `version`; a file rewritten since is skipped. */
  version: string;
  /** Each track the change was made for, so a changed file is skipped. */
  expect: Pick<AudioTrackInfo, "language" | "title">[];
  remove: number[];
  combine: number[];
  default: number | "master" | null;
  languages: Record<number, string>;
}
