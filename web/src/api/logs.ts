/**
 * What the CloudWatch Logs pages read: the region's newest lines (GET /api/cloudwatch_logs/lines), its log groups
 * (.../groups) and the lines beside one (.../around), from server/logs_pages.py. Times are ISO UTC, sizes bytes, costs
 * dollars.
 */

import type { Part } from "../blocks/types";
import type { NimAnswer } from "../lib/nimAnswers";
import type { PageFinding } from "./errors";

export interface LogsVerdict {
  tone: string;
  headline: string;
  detail: string;
}

/**
 * One line: `headline` its one-line summary, `pattern` the kind of line it is (a PagePattern's key), `problem` its place
 * in the page's problems (null for none).
 */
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
  pattern: string;
  problem: number | null;
}

/**
 * Lines that say the same thing: `signature` is the text they share, with <n>, <id> and <time> where they differ,
 * `counts` how many were written in each of the page's slices of time, and `state` whether they were still being
 * written as the window ended.
 */
export interface PagePattern {
  key: string;
  headline: string;
  signature: string;
  level: string;
  count: number;
  groups: [string, number][];
  first: string;
  last: string;
  counts: number[];
  state: "once" | "going" | "stopped";
}

/** The same error, however many times it was logged. */
export interface PageProblem extends PagePattern {
  newest: PageLine;
}

export interface FacetValue {
  text: string;
  lines: number;
  errors: number;
}

/** A field of the JSON lines found; `stands_out` is the value the errors share more than the others ('' for none). */
export interface Facet {
  name: string;
  lines: number;
  distinct: number;
  values: FacetValue[];
  stands_out: string;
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
  /** Whether its errors were all read, however much else was left. */
  has_every_error: boolean;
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
  /** What Nim can say when asked. */
  answers: NimAnswer[];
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
  groups: SearchedGroup[];
  kinds: KindCount[];
  picked_by: "named" | "busiest";
  groups_there: number;
  lines: PageLine[];
  /** A few lines of each kind from further back than `lines` goes, for when only that kind is looked at. */
  older: PageLine[];
  patterns: PagePattern[];
  patterns_there: number;
  facets: Facet[];
  words: string[];
  notes: LogsNote[];
  seconds: number;
  read_at: string;
}

/** The errors of as much time before a search's window, by kind; one that's missing is new only when `is_whole`. */
export interface EarlierPage {
  start: string;
  end: string;
  counts: Record<string, number>;
  is_whole: boolean;
}

/** A log group a request went through. */
export interface TraceStop {
  group: string;
  label: string;
  kind_label: string;
  first: string;
  last: string;
  lines: number;
  errors: number;
}

/** One request followed through every log group (GET .../trace), its lines oldest first. */
export interface TracePage {
  id: string;
  region: string;
  start: string;
  end: string;
  verdict: LogsVerdict;
  lines: PageLine[];
  lines_there: number;
  stops: TraceStop[];
  /** The longest time nothing was logged, `after` the line with this ID. */
  silence: { start: string; end: string; after: string; seconds: number } | null;
  /** The other IDs it goes by, the field that gave each and the log group whose line did. */
  linked: { id: string; name: string; label: string }[];
  searched: number;
  not_whole: string[];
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
  until: string | null;
  verdict: LogsVerdict;
  /** What Nim can say when asked. */
  answers: NimAnswer[];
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
