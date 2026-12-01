/**
 * What the Logs tab of a function's page does with the runs it read, none of it asking AWS: the chips that keep some
 * of them (failed, timed out, cold starts) and how many each keeps, a run's numbers in words, its place among the
 * runs shown for ‹ ›, the address of the read itself, and the runs a live stream brings merged into them.
 */

import type { RunInfo } from "../api/types";

/** The windows the tab offers, newest first: '' is the server's own (the last hour, a day for a request ID). */
export const WINDOWS = ["15m", "1h", "6h", "24h", "3d", "7d"];

/** A chip over the runs: what it says, and which runs it keeps. */
export interface RunChip {
  key: string;
  label: string;
  keeps: (run: RunInfo) => boolean;
}

const FAILING = new Set(["failed", "timeout"]);
const MS_PER_SECOND = 1000;
const SECONDS_SHOWN_FROM_MS = 1000;

export const RUN_CHIPS: RunChip[] = [
  { key: "all", label: "All", keeps: () => true },
  { key: "failed", label: "Failed", keeps: (run) => FAILING.has(run.status) },
  { key: "timeout", label: "Timed out", keeps: (run) => run.status === "timeout" },
  { key: "logged", label: "Logged an error", keeps: (run) => run.status === "logged" },
  { key: "cold", label: "Cold starts", keeps: (run) => run.cold },
];

/** The chip a key names, All for one there isn't. */
export function chipOf(key: string): RunChip {
  return RUN_CHIPS.find((chip) => chip.key === key) ?? (RUN_CHIPS[0] as RunChip);
}

/** How many runs each chip keeps, by its key. */
export function chipCounts(runs: RunInfo[]): Record<string, number> {
  return Object.fromEntries(RUN_CHIPS.map((chip) => [chip.key, runs.filter(chip.keeps).length]));
}

/** A run time in words: '850 ms', '5.70 s', '—' when the run hasn't ended. */
export function runTime(ms: number | null): string {
  if (ms === null) return "—";
  if (ms < SECONDS_SHOWN_FROM_MS) return `${Math.round(ms)} ms`;
  return `${(ms / MS_PER_SECOND).toFixed(2)} s`;
}

/** Memory used against what it had: '312 of 1,024 MB', '' until the run has ended. */
export function memoryUsed(run: RunInfo): string {
  if (run.max_memory_mb === null || run.memory_mb === null) return "";
  return `${run.max_memory_mb.toLocaleString("en-US")} of ${run.memory_mb.toLocaleString("en-US")} MB`;
}

/** What a run's line in the list says after its numbers: what made it fail, else its first line of its own. */
export function runSummary(run: RunInfo): string {
  if (run.error) return run.error.summary;
  const own = run.lines.find((line) => !/^(START|END|REPORT|INIT_START)\b/.test(line.text));
  return own?.text ?? "";
}

/** The run before or after the one open among the runs shown (`step` -1 or 1), or null at either end. */
export function stepRun(runs: RunInfo[], key: string, step: number): RunInfo | null {
  const index = runs.findIndex((run) => run.key === key);
  if (index < 0) return null;
  return runs[index + step] ?? null;
}

/** The read the tab asks for: GET /api/lambda_functions/runs with the function, the window and the search. */
export function runsAddress(name: string, options: { since: string; search: string; request: string }): string {
  const query = new URLSearchParams({ name });
  if (options.since) query.set("since", options.since);
  if (options.request) query.set("request_id", options.request);
  else if (options.search) query.set("search", options.search);
  return `api/lambda_functions/runs?${query.toString()}`;
}

/** The live stream the Logs tab follows: GET /api/live/lambda_functions/lines for the function. */
export function liveAddress(name: string): string {
  return `api/live/lambda_functions/lines?${new URLSearchParams({ name }).toString()}`;
}

function newestFirst(left: RunInfo, right: RunInfo): number {
  return Date.parse(right.start) - Date.parse(left.start);
}

/**
 * The runs read with the runs a live sample brought: a run of the same key is replaced (it came again whole, with its
 * new lines), a new one added, newest first.
 */
export function mergeRuns(runs: RunInfo[], fresh: RunInfo[]): RunInfo[] {
  if (!fresh.length) return runs;
  const byKey = new Map(runs.map((run) => [run.key, run]));
  for (const run of fresh) byKey.set(run.key, run);
  return [...byKey.values()].sort(newestFirst);
}
