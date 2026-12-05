/**
 * What a Lambda function's Performance and Cost tabs read (server/lambda_performance.py):
 * GET /api/lambda_functions/functions/<name>/performance?since=24h, every run's time and memory, the numbers they
 * come down to, the verdict and what the memory what-if works from. Times are ISO UTC, run times in ms.
 */

import type { PageFinding } from "./errors";

/** One run: when, how long it ran and was billed for, its memory, a cold start, and how it ended. */
export interface PageRun {
  request_id: string;
  time: string | null;
  duration_ms: number;
  billed_ms: number;
  memory_mb: number;
  used_mb: number;
  cold: boolean;
  init_ms: number | null;
  /** 'ok', 'timeout' or 'error'. */
  status: string;
  version: string;
}

/** The numbers a set of runs comes down to (run times of the runs that finished). */
export interface RunStats {
  runs: number;
  finished: number;
  timeouts: number;
  median_ms: number | null;
  p90_ms: number | null;
  p99_ms: number | null;
  longest_ms: number | null;
  memory_peak: number;
  cold_starts: number;
  start_up_ms: number | null;
  billed_ms: number;
}

/** How many finished runs took from `low` up to `high` ms. */
export interface RunTimeBin {
  low: number;
  high: number;
  runs: number;
}

/** Cold starts against warm runs. */
export interface ColdWarm {
  cold: number;
  warm: number;
  warm_median_ms: number;
  cold_median_ms: number;
  start_up_median_ms: number;
  start_up_share: number;
}

/** One container's memory, run after run. */
export interface PageContainer {
  stream: string;
  runs: number;
  first_mb: number;
  last_mb: number;
  climbing: boolean;
  mb_per_run: number;
}

/** What the memory what-if works from: prices, how the window scales to a month, and the sizes Lambda allows. */
export interface CostBasis {
  gb_second: number;
  request_million: number;
  month_factor: number;
  memory_steps: number[];
  least_mb: number;
  most_mb: number;
  memory_per_vcpu: number;
  cli: string;
  prices: string;
}

/** The report's answer in a sentence or two, and its tone. */
export interface PerformanceVerdict {
  headline: string;
  detail: string;
  tone: string;
}

/** A function's runs in a window, as the Performance tab draws them. */
export interface PerformancePage {
  function: { name: string; memory: number; timeout: number; architecture: string };
  since: string;
  until: string;
  window: string;
  window_days: number;
  timeout_s: number;
  verdict: PerformanceVerdict | null;
  stats: RunStats;
  before: RunStats | null;
  runs: PageRun[];
  bins: RunTimeBin[];
  cold_warm: ColdWarm | null;
  containers: PageContainer[];
  memory_mb: number;
  memory_peak_mb: number;
  memory_to_try: number | null;
  findings: PageFinding[];
  /** The checks its runs passed, a few words each ('No timeouts'), only for what was read. */
  passing: string[];
  basis: CostBasis;
  truncated: boolean;
  covered_from: string | null;
  errors: Record<string, string>;
}
