/** What GET /api/lambda_functions/functions answers: the region's functions, read in three steps. */

import type { Part } from "../blocks/types";
import type { PageFinding } from "./errors";

/** The steps the list is read in, in order: the functions, then CloudWatch's numbers, then who may call each. */
export type ListStep = "list" | "numbers" | "extras";

/** One function's line in the list, as far as the steps have read it. */
/** What AWS Compute Optimizer suggests for a function's memory (server/lambda_list.py's ListedSuggestion). */
export interface ListedSuggestion {
  suggested_mb: number | null;
  /** USD a month; null when it names no saving. */
  monthly_saving: number | null;
  risk: string;
  headline: string;
  tone: string;
}

export interface ListedFunction {
  name: string;
  arn: string;
  region: string;
  description: string;
  runtime: string;
  runtime_label: string;
  runtime_state: string;
  runtime_tone: string;
  memory_mb: number;
  timeout_s: number;
  architecture: string;
  package_type: string;
  last_modified: string | null;
  triggers: string[];
  is_public: boolean;
  /** Its dot: 'bad', 'warn', 'ok', 'idle', or '' before CloudWatch is read. */
  tone: string;
  headline: string;
  warnings: number;
  findings: PageFinding[];
  calls: number | null;
  errors: number | null;
  error_rate: number | null;
  error_level: string;
  throttles: number | null;
  avg_ms: number | null;
  max_ms: number | null;
  last_called: string | null;
  monthly_cost: number | null;
  /** (calls, failed calls) a day for the last 14 days, oldest first. */
  trend: [number, number][];
  /** Its place in a "problems first" order, compared item by item, higher first. */
  rank: number[];
  /** What AWS Compute Optimizer suggests for its memory, once the extras are read; absent before. */
  suggestion?: ListedSuggestion | null;
}

/** A note above the list, its words as parts. */
export interface ListNote {
  level: string;
  message: string;
  parts: Part[];
}

/** The functions in a region as far as `steps` have read them. */
export interface FunctionList {
  region: string;
  regions: string[];
  region_choices: string[];
  steps: ListStep[];
  days: number;
  until: string | null;
  functions: ListedFunction[];
  notes: ListNote[];
  metrics_read: number;
  read_cost: number;
  read_at: string;
  from_memory: boolean;
  skipped: string[];
  /** What the functions' runtimes come to; null when every one is supported (missing from a list kept before). */
  runtimes?: RuntimeNotice | null;
}

/**
 * How many functions are on a runtime past end of support (`ended`) or near it (`ending`), when Lambda stops updating
 * them (`blocks_updates`, a day), and the busiest of them with the runtime to move it to, in words.
 */
export interface RuntimeNotice {
  tone: string;
  headline: string;
  detail: string;
  ended: number;
  ending: number;
  total: number;
  blocked: number;
  blocks_updates: string | null;
  busiest: string;
  busiest_calls: number | null;
  move_to: string;
}
