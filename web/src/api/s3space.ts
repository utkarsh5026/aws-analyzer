/**
 * What takes the space below an S3 folder, as the server sends it (server/s3_space.py): its totals, what it's made of
 * by subfolder, type, storage class and age, a few files worth naming, the sentence the page leads with, findings and
 * the checks that passed. Times are ISO UTC.
 */

import type { NimAnswer } from "../lib/nimAnswers";
import type { PageFinding } from "./errors";
import type { ListedFile } from "./s3looks";

export interface SpaceAsked {
  uri: string;
  /** How many files to read at most; null reads every one, left out the server's own first limit. */
  limit?: number | null;
}

export interface SpacePart {
  name: string;
  files: number;
  size: number;
  /** What a subfolder's part opens, '' for the rest. */
  uri: string;
  /** Dollars a month, for a storage class whose price is known. */
  cost_month: number | null;
}

export interface SpaceFile {
  uri: string;
  name: string;
  size: number;
  modified: string;
}

export interface SpaceProgress {
  files: number;
  size: number;
}

/** One tile of the map: a folder two levels down (`inner` '' for the files right in `outer`). */
export interface MapPart {
  outer: string;
  inner: string;
  uri: string;
  files: number;
  size: number;
  cost_month: number;
  average_days: number;
  storage_class: string;
  type: string;
}

/** The files of one size band and one age band, with the largest of them. */
export interface FieldCell {
  size_band: number;
  age_band: number;
  files: number;
  size: number;
  cost_month: number;
  largest: ListedFile[];
}

/** Files by age: [days, storage class, 1 when too small to move, files, bytes, dollars a month, those times their age]. */
export type AgeRow = [number, string, number, number, number, number, number];

/** What a lifecycle rule's sums need. */
export interface LifecycleRates {
  storage: Record<string, number>;
  moves: Record<string, number>;
  minimum_days: Record<string, number>;
  order: Record<string, number>;
  /** An archived file's index: bytes at its class's rate, and at Standard's. */
  index_bytes: number[];
}

export interface Landscape {
  places: MapPart[];
  other_places: number;
  sizes: string[];
  ages: string[];
  cells: FieldCell[];
  largest: ListedFile[];
  newest: ListedFile[];
  oldest: ListedFile[];
  months: { month: string; files: number; size: number }[];
  by_age: AgeRow[];
  field_verdict: { tone: string; headline: string; detail: string };
  rates: LifecycleRates;
}

export interface SpacePage {
  uri: string;
  read_at: string;
  files: number;
  size: number;
  cost_month: number;
  has_own_prices: boolean;
  /** Whether every file below the folder was read. */
  is_whole: boolean;
  is_stopped: boolean;
  seconds: number;
  newest: SpaceFile | null;
  oldest: SpaceFile | null;
  cold: SpacePart;
  cold_saving: number;
  folders: SpacePart[];
  other_folders: number;
  types: SpacePart[];
  classes: SpacePart[];
  ages: SpacePart[];
  largest: SpaceFile[];
  verdict: { tone: string; headline: string; detail: string };
  findings: PageFinding[];
  /** What Nim can say when asked. */
  answers: NimAnswer[];
  passing: string[];
  landscape: Landscape;
}
