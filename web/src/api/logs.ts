/**
 * What the CloudWatch Logs pages read: the region's newest lines (GET /api/cloudwatch_logs/lines), its log groups
 * (.../groups) and the lines beside one (.../around), from server/logs_pages.py. Times are ISO UTC, sizes bytes, costs
 * dollars.
 */

import type { Part } from "../blocks/types";
import type { PageFinding } from "./errors";

export interface LogsVerdict {
  tone: string;
  headline: string;
  detail: string;
}

/** One line: `headline` its one-line summary, `problem` its place in the page's problems (null for none). */
export interface PageLine {
  id: string;
  time: string;
  group: string;
  label: string;
  stream: string;
  level: string;
  headline: string;
  message: string;
  fields: [string, string][];
  request_id: string;
  function: string;
  /** `headline` with what varies taken out ('Timeout after <n> s'): lines that say the same share it. */
  shape: string;
  problem: number | null;
}

/** The same error, however many times it was logged. */
export interface PageProblem {
  headline: string;
  shape: string;
  count: number;
  groups: [string, number][];
  first: string;
  last: string;
  newest: PageLine;
}

/** A log group a search read; `covered_from` is how far back it's complete when it was cut short. */
export interface SearchedGroup {
  name: string;
  label: string;
  kind: string;
  kind_label: string;
  lines: number;
  errors: number;
  cut_short: boolean;
  covered_from: string | null;
  problem: string;
}

export interface KindCount {
  key: string;
  label: string;
  count: number;
}

export interface LineBucket {
  start: string;
  end: string;
  lines: number;
  errors: number;
}

export interface LogsNote {
  level: string;
  parts: Part[];
}

export interface LinesPage {
  region: string;
  start: string;
  end: string;
  verdict: LogsVerdict;
  totals: {
    lines: number;
    errors: number;
    searched: number;
    holding: number;
    cut_short: number;
    failed: number;
    problems: number;
  };
  buckets: LineBucket[];
  problems: PageProblem[];
  /** The shape of every error found, for a live view to tell a new one. */
  known_errors: string[];
  groups: SearchedGroup[];
  kinds: KindCount[];
  picked_by: "named" | "busiest";
  groups_there: number;
  lines: PageLine[];
  words: string[];
  notes: LogsNote[];
  seconds: number;
  read_at: string;
}

/** A log group's line in the list; `lines`, `bytes` and `monthly_cost` are null until CloudWatch's numbers are read. */
export interface ListedGroup {
  name: string;
  label: string;
  kind: string;
  kind_label: string;
  stored_bytes: number;
  retention_days: number | null;
  created: string | null;
  log_class: string;
  is_readable: boolean;
  lines: number | null;
  bytes: number | null;
  trend: number[];
  storage_cost: number;
  monthly_cost: number | null;
  findings: PageFinding[];
}

export interface GroupsPage {
  region: string;
  steps: string[];
  days: number;
  verdict: LogsVerdict;
  groups: ListedGroup[];
  kinds: KindCount[];
  notes: LogsNote[];
  metrics_read: number;
  read_cost: number;
  read_at: string;
}

export interface AroundPage {
  group: string;
  stream: string;
  at: string;
  lines: PageLine[];
}

/** What the live stream sends every few seconds: the new lines, newest first, and how many more there were. */
export interface LogsSample {
  read_at: string;
  groups: string[];
  lines: PageLine[];
  cut: number;
  failed: string[];
  /** Whether a log group wrote more since the last read than a read takes. */
  skipped: boolean;
}
