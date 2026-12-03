/**
 * S3's largest, newest and oldest files as the server sends them (server/s3_ranked.py): the files in order, what the
 * scan read, the sentence the page leads with, the folder most of them are in, old files still in Standard, findings
 * and the next calls worth running. Times are ISO UTC.
 */

import type { Action, Tone, VerdictBlock } from "../blocks/types";
import type { PageFinding } from "./errors";

export type RankingName = "largest" | "newest" | "oldest";

export interface RankedFile {
  uri: string;
  key: string;
  name: string;
  folder: string;
  size: number;
  modified: string;
  storage_class: string;
  cost_month: number;
  is_stale: boolean;
  looks_unfinished: boolean;
}

export interface ClassShare {
  storage_class: string;
  files: number;
  size: number;
}

export interface FolderShare {
  folder: string;
  files: number;
  size: number;
}

export interface StaleFiles {
  files: number;
  size: number;
  cost_now: number;
  cost_archived: number;
  saving: number;
  folder: string;
}

export interface RankedNextStep {
  call: string;
  why: string;
  action: Action;
}

export interface RankedVerdict extends Omit<VerdictBlock, "tone"> {
  tone: Tone;
}

export interface RankedPage {
  uri: string;
  bucket: string;
  ranking: RankingName;
  n: number;
  read_at: string;
  scanned_files: number;
  scanned_bytes: number;
  top_bytes: number;
  top_cost_month: number;
  verdict: RankedVerdict;
  files: RankedFile[];
  classes: ClassShare[];
  lead: FolderShare | null;
  stale: StaleFiles | null;
  findings: PageFinding[];
  next: RankedNextStep[];
}
