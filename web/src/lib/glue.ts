/**
 * A Glue job's own page (`#/glue/@job/orders-daily-etl`) and a run's (`#/glue/@job_run/jr_...?job=orders-daily-etl`):
 * their tabs and addresses, the verdict's buttons, and the arithmetic of the runs' and metrics' charts. The region's
 * list of jobs is glueList.ts.
 */

import type { JobPage, JobRun, MetricPoint, RunPage } from "../api/glue";
import { dayLimits } from "./dayWindow";
import { ranWords } from "./ecs";
import { pageRoute } from "./route";
import { readArgs, type TimeWindow, windowArgs, windowFromArgs } from "./timeWindow";

export const GLUE = "glue";
export const JOB_KIND = "job";
export const JOB_RUN_KIND = "job_run";
/** The list of jobs' address: #/glue/jobs. */
export const JOB_LIST_PAGE = "jobs";
export const OVERVIEW_TAB = "overview";
export const RUNS_TAB = "runs";
export const SETTINGS_TAB = "settings";
export const DEFAULT_SINCE = "7d";
/** The days the job list can read: Glue remembers a run for 90. */
export const DAY_LIMITS = dayLimits("rolling", 7, 90, 90);

export interface JobTab {
  key: string;
  label: string;
  /** What the tab answers, in one sentence: its hover card's first line. */
  about: string;
  shows: string[];
  reads: string;
}

export const JOB_TABS: JobTab[] = [
  {
    key: OVERVIEW_TAB,
    label: "Overview",
    about: "Does this job work, and what should I fix first?",
    shows: ["Every run, how long it took and how it went", "Why runs failed", "What it costs, and how to pay less"],
    reads: "Glue, and CloudWatch for the newest run's Spark metrics",
  },
  {
    key: RUNS_TAB,
    label: "Runs",
    about: "How did each run go?",
    shows: ["Each run's outcome, length and cost", "Its retries, and why the failed ones failed"],
    reads: "Glue, which remembers a run for 90 days",
  },
  {
    key: SETTINGS_TAB,
    label: "Settings",
    about: "How is it set up?",
    shows: ["Its script, workers, timeout and retries", "Names of your own arguments, never their values"],
    reads: "Glue's job and triggers",
  },
];

/** The tab an address names, the Overview when it names none or one there isn't. */
export function jobTabOf(args: Record<string, string>): JobTab {
  return JOB_TABS.find((tab) => tab.key === args.tab) ?? (JOB_TABS[0] as JobTab);
}

/** The window an address asks for (since=, until=), the last 7 days when it asks for none. */
export function jobWindow(args: Record<string, string>, now: Date): TimeWindow {
  return windowFromArgs(args, now, DEFAULT_SINCE, { allowDays: false });
}

/** A window as the address keeps it: nothing for the last 7 days. */
export function windowOptions(window: TimeWindow): Record<string, string> {
  if (window.kind === "recent" && window.since === DEFAULT_SINCE) return {};
  const { since = "", until = "" } = windowArgs(window);
  return { since, until };
}

/** A job's page on a tab (the Overview when ''), with a window's options and its own (show=failed, cause=memory). */
export function jobPage(name: string, tab = "", options: Record<string, string> = {}): string {
  const picked: Record<string, string> = tab && tab !== OVERVIEW_TAB ? { tab } : {};
  return pageRoute(GLUE, JOB_KIND, name, { ...picked, ...options });
}

/** A run's own page. */
export function runPage(job: string, run: string): string {
  return pageRoute(GLUE, JOB_RUN_KIND, run, { job });
}

/** GET /api/glue/job over a window. */
export function jobAddress(name: string, window: TimeWindow, now: Date): string {
  const { since = "", until = "" } = readArgs(window, now);
  const query = new URLSearchParams({ name });
  if (since) query.set("since", since);
  if (until) query.set("until", until);
  return `api/${GLUE}/job?${query.toString()}`;
}

/** GET /api/glue/run. */
export function runAddress(job: string, run: string): string {
  return `api/${GLUE}/run?${new URLSearchParams({ job, run }).toString()}`;
}

/** GET /api/glue/run-log, for the run's errors unless another stream is named. */
export function runLogAddress(job: string, run: string, stream = ""): string {
  const query = new URLSearchParams({ job, run });
  if (stream) query.set("stream", stream);
  return `api/${GLUE}/run-log?${query.toString()}`;
}

const SHORT_ID = 8;

/** A run's ID short enough to read: 'jr_e560848b', and which retry it is. */
export function shortRunId(id: string): string {
  const [base = id, retry] = id.split("_attempt_");
  const short = base.slice(0, "jr_".length + SHORT_ID);
  return retry ? `${short} · retry ${retry}` : short;
}

/** Whether a run failed. */
export function isFailed(run: JobRun): boolean {
  return run.tone === "bad";
}

export interface PageLink {
  label: string;
  href: string;
  isPrimary: boolean;
}

/** The verdict's buttons on a job's page: the newest run that failed (or is going) when there is one, and every run. */
export function jobLinks(page: JobPage, options: Record<string, string>): PageLink[] {
  const { name } = page.job;
  const all = { label: "All its runs", href: jobPage(name, RUNS_TAB, options), isPrimary: false };
  const failed = page.runs.find(isFailed);
  if (failed && page.verdict.tone !== "ok") {
    return [{ label: "See why it failed", href: runPage(name, failed.id), isPrimary: true }, all];
  }
  const going = page.runs.find((run) => run.tone === "going");
  if (going) return [{ label: "See the run", href: runPage(name, going.id), isPrimary: true }, all];
  return page.runs.length ? [all] : [];
}

/** The verdict's buttons on a run's page: the last run that worked, to compare with, and the job. */
export function runLinks(page: RunPage): PageLink[] {
  const { name } = page.job;
  const job = { label: "The job", href: jobPage(name), isPrimary: false };
  if (!page.before || page.run.tone !== "bad") return [job];
  return [{ label: "Last run that worked", href: runPage(name, page.before.id), isPrimary: false }, job];
}

/** A bar of the runs' chart: one run, or several neighbours when there are more runs than bars fit. */
export interface RunBar {
  runs: JobRun[];
  seconds: number;
  tone: string;
}

const TONE_ORDER = ["bad", "going", "idle", "ok"];

function worstTone(runs: JobRun[]): string {
  return TONE_ORDER.find((tone) => runs.some((run) => run.tone === tone)) ?? "ok";
}

/** The runs as at most `most` bars, oldest first, each as tall as its longest run and as bad as its worst. */
export function barsOf(newestFirst: JobRun[], most: number): RunBar[] {
  const runs = [...newestFirst].reverse();
  const perBar = Math.max(Math.ceil(runs.length / Math.max(most, 1)), 1);
  const bars: RunBar[] = [];
  for (let start = 0; start < runs.length; start += perBar) {
    const together = runs.slice(start, start + perBar);
    const seconds = Math.max(...together.map((run) => run.seconds));
    bars.push({ runs: together, seconds, tone: worstTone(together) });
  }
  return bars;
}

/** The first bar of each day, at least `apart` bars from the label before it. */
export function dayMarks(bars: RunBar[], apart: number): { index: number; label: string }[] {
  const marks: { index: number; label: string }[] = [];
  let before = "";
  bars.forEach((bar, index) => {
    const started = bar.runs[0]?.started;
    if (!started) return;
    const label = new Date(started).toLocaleDateString("en-US", { month: "short", day: "numeric" });
    const last = marks.at(-1);
    if (label !== before && (!last || index - last.index >= apart)) marks.push({ index, label });
    before = label;
  });
  return marks;
}

const NICE_SECONDS = [
  1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14_400, 21_600, 43_200, 86_400, 172_800, 604_800,
];
const MOST_TICKS = 4;

/** Round times up the side of a chart whose longest run took `longest` seconds, 0 first. */
export function timeTicks(longest: number): number[] {
  const step = NICE_SECONDS.find((seconds) => longest / seconds <= MOST_TICKS) ?? Math.ceil(longest / MOST_TICKS);
  const count = Math.max(Math.ceil(longest / step), 1);
  return Array.from({ length: count + 1 }, (_, index) => index * step);
}

/** How long, in words, '—' when it isn't known. */
export function tookTime(seconds: number | null): string {
  return seconds === null ? "—" : ranWords(seconds);
}

const PERCENT = 100;
const MUCH_LONGER = 1.95;

/** How a run's length compares with the job's usual one: '2.1x the usual 27 min', '40% of the usual 27 min'. */
export function againstUsual(seconds: number, typical: number | null): string {
  if (!typical) return "no other run to compare with";
  const ratio = seconds / typical;
  if (ratio >= MUCH_LONGER) return `${ratio.toFixed(1)}x the usual ${ranWords(typical)}`;
  return `${Math.round(ratio * PERCENT)}% of the usual ${ranWords(typical)}`;
}

/** What the Runs tab narrows to: how they went (show=failed or worked) and one cause (cause=memory). */
export function runsShown(runs: JobRun[], args: Record<string, string>): JobRun[] {
  return runs.filter((run) => {
    if (args.show === "failed" && !isFailed(run)) return false;
    if (args.show === "worked" && run.tone !== "ok") return false;
    return !args.cause || run.cause === args.cause;
  });
}

export type MetricKey = "driver_heap" | "executor_heap" | "cpu";

/** A line through one of a run's metrics, broken where a moment has none. */
export function metricPath(
  points: MetricPoint[],
  key: MetricKey,
  x: (at: string) => number,
  y: (share: number) => number,
): string {
  let path = "";
  let isDrawing = false;
  for (const point of points) {
    const value = point[key];
    if (value === null) {
      isDrawing = false;
      continue;
    }
    path += `${isDrawing ? "L" : "M"}${x(point.at).toFixed(1)},${y(value).toFixed(1)}`;
    isDrawing = true;
  }
  return path;
}

/** The highest one of a run's metrics reached, or null when it has none. */
export function highestOf(points: MetricPoint[], key: MetricKey): number | null {
  const values = points.map((point) => point[key]).filter((value): value is number => value !== null);
  return values.length ? Math.max(...values) : null;
}

/** The minutes of a timeout in words: '48 h', '1 h 30 min'. */
export function timeoutWords(minutes: number): string {
  return ranWords(minutes * 60);
}
