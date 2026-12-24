/**
 * What takes the space below an S3 folder, as the server sends it (server/s3_space.py): its totals, what it's made of
 * by subfolder, type, storage class and age, a few files worth naming, the sentence the page leads with, findings and
 * the checks that passed. Times are ISO UTC.
 */

import type { PageFinding } from "./errors";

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
  passing: string[];
}
