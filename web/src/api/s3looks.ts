/**
 * The looks of S3's Analytics but for the space, as the server sends them (server/s3_looks.py): each a page with the
 * sentence it opens with, its body and its findings. Times are ISO UTC, folders end in '/' ('' for the top one).
 */

import type { PageFinding } from "./errors";

export interface CountSize {
  count: number;
  size: number;
}

export interface LookPage<Body> {
  uri: string;
  read_at: string;
  verdict: { tone: string; headline: string; detail: string };
  body: Body;
  findings: PageFinding[];
}

export interface LookProgress {
  files: number;
  size: number;
  total?: number | null;
  doing?: string;
}

export interface ListedFile {
  key: string;
  size: number;
  modified: string;
  storage_class: string;
}

export interface CopyGroup {
  size: number;
  cost_month: number;
  matched_by: string;
  /** Why its first file is the one to keep. */
  why: string;
  files: ListedFile[];
  more: number;
}

export interface FolderTie {
  source: string;
  target: string;
  copies: CountSize;
  cost: number;
}

export interface Copies {
  method: string;
  files: number;
  size: number;
  copies: number;
  spare_size: number;
  cost_month: number;
  group_count: number;
  groups: CopyGroup[];
  ties: FolderTie[];
  other_ties: number;
  spare_folders: { folder: string; files: number; size: number }[];
  unsure: CountSize;
  bytes_read: number;
  files_read: number;
  versioning: string;
}

export interface KeptVersion {
  id: string;
  at: string;
  size: number;
  is_marker: boolean;
  is_current: boolean;
  replaced: string | null;
  /** How many newer versions that aren't current are kept after it. */
  newer: number;
}

export interface KeyHistory {
  key: string;
  old: CountSize;
  cost_month: number;
  is_deleted: boolean;
  versions: KeptVersion[];
  more: number;
}

/** Old versions by age: [days since replaced, newer old versions kept, versions, bytes, dollars a month]. */
export type OldAge = [number, number, number, number, number];

export interface Versions {
  versioning: string;
  current: CountSize;
  replaced: CountSize;
  deleted: CountSize;
  markers: number;
  deleted_keys: number;
  lone_markers: number;
  cost_current: number;
  cost_old: number;
  keys_with_old: number;
  is_whole: boolean;
  by_age: OldAge[];
  folders: { name: string; count: number; size: number }[];
  histories: KeyHistory[];
  cleaned_by: { id: string; prefix: string; days: number; keep: number }[];
}

export interface FolderSides {
  folder: string;
  only_a: CountSize;
  only_b: CountSize;
  different: CountSize;
  same: CountSize;
  unsure: CountSize;
}

export type DifferenceKind = "only_a" | "only_b" | "different" | "unsure";

export interface FileDifference {
  path: string;
  kind: DifferenceKind;
  size_a: number | null;
  size_b: number | null;
  modified_a: string | null;
  modified_b: string | null;
  newer: "" | "a" | "b";
}

export interface CopyWay {
  source: string;
  target: string;
  files: number;
  size: number;
  writes_over_newer: number;
  command: string;
}

export interface Comparison {
  other: string;
  names: [string, string];
  same: number;
  unsure: number;
  only_a: CountSize;
  only_b: CountSize;
  different: number;
  folders: FolderSides[];
  other_folders: number;
  files: FileDifference[];
  file_count: number;
  ways: CopyWay[];
}

export type FileState =
  | "ok"
  | "scanned"
  | "locked"
  | "misnamed"
  | "broken"
  | "drifted"
  | "empty"
  | "archived"
  | "unread";

export interface InsideFile {
  key: string;
  size: number;
  kind: string;
  state: FileState;
  summary: string;
  problem: string;
  notes: string[];
  facts: Record<string, unknown>;
}

export interface KindTotal {
  kind: string;
  words: string;
  files: number;
  size: number;
  problems: number;
  totals: Record<string, number>;
  estimated: string[];
}

export interface TableShape {
  columns: string[];
  files: string[];
  rows: number;
  is_usual: boolean;
}

export interface ShapedFolder {
  folder: string;
  kind: string;
  columns: string[];
  more_columns: number;
  shapes: TableShape[];
}

export interface Inside {
  files: InsideFile[];
  kinds: KindTotal[];
  shapes: ShapedFolder[];
  is_whole: boolean;
  limit: number;
  bytes_read: number;
  requests: number;
  seconds: number;
}

export interface SizedBucket {
  name: string;
  region: string;
  created: string | null;
  files: number | null;
  size: number | null;
  cost_month: number | null;
}

/** A lifecycle rule ready to add, and what the bucket's own rules mean for it (GET api/s3/lifecycle). */
export interface RuleCode {
  rule: string;
  command: string;
  keeps: { id: string; prefix: string; status: string }[];
  replaces: string;
  unread: string;
}
