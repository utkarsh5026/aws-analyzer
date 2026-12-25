/**
 * What a Lambda function's Errors tab reads (server/lambda_pages.py): its errors as data,
 * GET /api/lambda_functions/functions/<name>/errors, and the lines of its package around one,
 * GET /api/lambda_functions/functions/<name>/source. Times are ISO UTC.
 */

import type { Action, Finding, Part } from "../blocks/types";
import type { NimAnswer } from "../lib/nimAnswers";

/** Where a traceback says the function's own code failed (lambda_functions' CodeFrame). */
export interface CodeFrame {
  path: string;
  line: number;
  function: string;
  /** It's in a library the package bundles, not the function's own code. */
  library: boolean;
}

/** One cause of errors: lines that share a kind and message (numbers and IDs blanked out). */
export interface PageCause {
  kind: string;
  message: string;
  example: string;
  count: number;
  first: string;
  last: string;
  /** When each of its lines was logged, oldest first. */
  times: string[];
  versions: string[];
  /** A few runs that logged it, newest first. */
  request_ids: string[];
  /** 'new', 'still failing' or 'stopped'. */
  state: string;
  state_says: string;
  means: Part[];
  steps: Part[][];
  frame: CodeFrame | null;
  /** What to search the logs for to find its runs. */
  search: string;
}

/** The chart's columns: each one's start, how long each is, CloudWatch's counts, and each cause's lines in them. */
export interface ChartColumns {
  starts: string[];
  /** Seconds a column covers. */
  period: number;
  calls: number[] | null;
  failed: number[] | null;
  /** A lane per cause, in the order of the causes, a count per column. */
  lanes: number[][];
}

/** The verdict at the top: the answer in a sentence, the numbers behind it, and its tone. */
export interface ErrorsVerdict {
  headline: string;
  detail: string;
  tone: string;
}

/** A log line as the tab lists it. */
export interface PageLine {
  time: string;
  request_id: string | null;
  stream: string;
  message: string;
  line: string;
  level: string;
  matched: boolean;
}

/** What happened to some of the failed events (lambda_functions' EventFate). */
export interface EventFate {
  /** 'lost', 'kept', 'waiting', 'at risk', 'safe' or 'unknown'. */
  outcome: string;
  source: string;
  headline: string;
  says: string;
  basis: string;
  count: number | null;
  place: string;
}

/** A published version of the function: when it was published is a deploy. */
export interface PublishedVersion {
  version: string;
  last_modified: string | null;
  description: string;
}

/** A finding as the page draws it: the block's finding, with the calls it names. */
export interface PageFinding extends Finding {
  actions: Action[];
}

/** CloudWatch's numbers over the window. */
export interface WindowMetrics {
  invocations: number;
  errors: number;
  throttles: number;
}

/** A function's errors from `since` to `until`. */
export interface ErrorsPage {
  function: {
    name: string;
    region: string;
    timeout: number;
    last_modified: string | null;
    /** 'Zip', or 'Image' for a container image, whose code the server can't read. */
    package_type: string;
    /** The VPC it runs in, or null outside one. */
    vpc_id?: string | null;
  };
  since: string;
  until: string;
  verdict: ErrorsVerdict;
  causes: PageCause[];
  chart: ChartColumns;
  /** The sentence that reads the chart. */
  pattern: string;
  newest: PageLine[];
  fates: EventFate[];
  findings: PageFinding[];
  metrics: WindowMetrics | null;
  versions: PublishedVersion[];
  errors_found: number;
  /** The read stopped at its limit, back to covered_from. */
  truncated: boolean;
  covered_from: string | null;
  /** What Nim can answer beside the verdict: why it fails, and whether it's serious. */
  answers: NimAnswer[];
  errors: Record<string, string>;
  fate_errors: Record<string, string>;
}

/** A line of a source file and its number. */
export interface SourceLine {
  number: number;
  text: string;
}

/** The lines of a package's file around one. */
export interface SourcePage {
  function: string;
  file: string;
  line: number;
  start: number;
  end: number;
  lines: SourceLine[];
  handler_file: string | null;
  total_lines: number;
  /** Why there are no lines: a container image, a binary or a secrets file. Empty when there are. */
  note: string;
}
