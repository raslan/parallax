/** One file's change for `POST /audio-controls/apply`. Tracks are numbered from 0 in file order. */
export interface TrackChangeBody {
  path: string;
  /** The language of each track the change was made for, so a changed file is skipped. */
  expect: string[];
  remove: number[];
  combine: number[];
  default: number | "master" | null;
  languages: Record<number, string>;
}
