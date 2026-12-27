/**
 * The Executions tab of a state machine's page, pure: where its list and one execution are read, which executions a
 * chip and the search keep, the execution and step the address picks, the chart of every execution by when it started
 * and how long it took (a log scale of time, its ticks in words), a step's or try's tone, and the views of one
 * execution.
 */

import type { ExecutionsTab, PageExecution, StepDetail } from "../api/stepfunctions";
import { type DayWindow, dayQuery } from "./dayWindow";
import { COMPARE_VIEW } from "./executionPage";
import { STEPFUNCTIONS } from "./machinePage";

export const EXECUTIONS_TAB = "executions";

const FAILED = new Set(["FAILED", "TIMED_OUT", "ABORTED"]);
const MS_PER_DAY = 86_400_000;
const LEAST_SECONDS = 0.1;

/** The chips over the list: what each keeps. */
export const STATUS_CHIPS: { key: string; label: string; keeps: (status: string) => boolean }[] = [
  { key: "all", label: "All", keeps: () => true },
  { key: "failed", label: "Didn't succeed", keeps: (status) => FAILED.has(status) },
  { key: "running", label: "Running", keeps: (status) => status === "RUNNING" || status === "PENDING_REDRIVE" },
  { key: "succeeded", label: "Succeeded", keeps: (status) => status === "SUCCEEDED" },
];

/** The views of one execution, in the order its bar lists them. */
export const EXECUTION_VIEWS: { key: string; label: string }[] = [
  { key: "steps", label: "Steps" },
  { key: "graph", label: "Graph" },
  { key: "data", label: "Input & output" },
  { key: COMPARE_VIEW, label: "Compare" },
  { key: "commands", label: "Commands" },
];

/** Where a state machine's executions are read. */
export function executionsAddress(name: string, days: DayWindow): string {
  return `api/${STEPFUNCTIONS}/executions/${encodeURIComponent(name)}?${new URLSearchParams(dayQuery(days))}`;
}

/** Where one execution is read: by its ARN, with when it started (where an Express execution's lines are). */
export function executionAddress(machine: string, execution: PageExecution): string {
  const query = new URLSearchParams({ machine, ref: execution.arn });
  if (execution.start) query.set("started", execution.start);
  return `api/${STEPFUNCTIONS}/execution?${query.toString()}`;
}

/** Whether an execution didn't succeed: it failed, timed out or was aborted. */
export function isUnsuccessful(status: string): boolean {
  return FAILED.has(status);
}

/** An execution's or step's tone: 'bad' failed or timed out, 'warn' aborted, 'run' running, 'ok' succeeded. */
export function toneOf(status: string): string {
  const upper = status.toUpperCase();
  if (upper === "ABORTED") return "warn";
  if (FAILED.has(upper) || upper === "TIMED OUT") return "bad";
  if (upper === "SUCCEEDED" || upper === "OK" || upper === "ENDED") return "ok";
  return "run";
}

/** How many executions each chip keeps. */
export function chipCounts(executions: PageExecution[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const chip of STATUS_CHIPS) {
    counts[chip.key] = executions.filter((execution) => chip.keeps(execution.status)).length;
  }
  return counts;
}

/** The executions a chip and the search keep: every word of the search in its name, status, error or cause. */
export function filterExecutions(executions: PageExecution[], chip: string, text: string): PageExecution[] {
  const keeps = (STATUS_CHIPS.find((each) => each.key === chip) ?? STATUS_CHIPS[0])?.keeps ?? (() => true);
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return executions.filter((execution) => {
    if (!keeps(execution.status)) return false;
    const haystack = [execution.name, execution.status, execution.error, execution.cause].join(" ").toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}

/**
 * The execution the address picks (by name or ARN), else the newest that didn't succeed, else the newest; undefined
 * when there's none.
 */
export function pickedExecution(executions: PageExecution[], named: string): PageExecution | undefined {
  if (named) {
    const found = executions.find((execution) => execution.name === named || execution.arn === named);
    if (found) return found;
  }
  return executions.find((execution) => isUnsuccessful(execution.status)) ?? executions[0];
}

/** The step a view opens on: the one named (by index), else the failed one deepest in, else the last one that didn't finish, else the first. */
export function pickedStep(steps: StepDetail[], index: string): StepDetail | undefined {
  const asked = steps.find((step) => String(step.index) === index);
  if (asked) return asked;
  const failed = steps.filter((step) => step.status === "failed" && step.attempts.length > 0);
  const unfinished = steps.filter((step) => step.status !== "ok");
  return failed.at(-1) ?? steps.find((step) => step.status === "failed") ?? unfinished.at(-1) ?? steps[0];
}

/** Why an execution shows no output, by how it stands. */
export function noOutputWords(status: string): string {
  if (status === "SUCCEEDED") return "It ended with no output.";
  return isUnsuccessful(status) ? "No output: it didn't succeed." : "No output yet: it hasn't ended.";
}

/** The step a state's row or box opens: its last failed run when it has one, else its first. */
export function stepNamed(steps: StepDetail[], name: string): StepDetail | undefined {
  const matching = steps.filter((step) => step.name === name);
  return matching.findLast((step) => step.status === "failed") ?? matching[0];
}

/** The execution before or after one in a list (`by` -1 or 1), or undefined at its ends. */
export function stepThrough(list: PageExecution[], current: PageExecution, by: number): PageExecution | undefined {
  const at = list.findIndex((execution) => execution.arn === current.arn);
  return at < 0 ? undefined : list[at + by];
}

/** A JSON text as its value, or undefined when it isn't JSON. */
export function jsonOf(text: string): unknown {
  if (!text.trim()) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** What a piece of data holds, in a word or two for its button: '3 keys', '1 item', 'text', 'none'. */
export function dataSize(text: string): string {
  if (!text) return "none";
  const value = jsonOf(text);
  if (value === null || typeof value !== "object") return value === undefined ? "text" : "1 value";
  const count = Object.keys(value).length;
  const noun = Array.isArray(value) ? "item" : "key";
  return `${count.toLocaleString("en-US")} ${noun}${count === 1 ? "" : "s"}`;
}

/** One execution as a dot on the chart: where, its tone, and the execution. */
export interface Dot {
  x: number;
  y: number;
  tone: string;
  execution: PageExecution;
}

/** A tick on the chart's time axis: where, and what it says. */
export interface Tick {
  at: number;
  label: string;
}

const TIME_TICKS: [number, string][] = [
  [0.1, "100 ms"],
  [1, "1 s"],
  [10, "10 s"],
  [60, "1 min"],
  [600, "10 min"],
  [3600, "1 h"],
  [36_000, "10 h"],
  [86_400, "1 day"],
  [864_000, "10 days"],
];

/** The chart's range of times, in seconds: the decade ticks around the shortest and longest, at least two ticks. */
export function timeRange(executions: PageExecution[], now: number): [number, number] {
  const seconds = executions.map((execution) => tookSeconds(execution, now)).filter((value) => value > 0);
  const least = Math.max(LEAST_SECONDS, Math.min(...seconds, 1));
  const most = Math.max(...seconds, 10);
  const low = [...TIME_TICKS].reverse().find(([at]) => at <= least)?.[0] ?? LEAST_SECONDS;
  const high = TIME_TICKS.find(([at]) => at >= most)?.[0] ?? most;
  return [low, Math.max(high, low * 10)];
}

/** How long an execution took, or has run so far. */
export function tookSeconds(execution: PageExecution, now: number): number {
  if (execution.seconds !== null) return execution.seconds;
  if (!execution.start) return 0;
  return Math.max(0, (now - Date.parse(execution.start)) / 1000);
}

/** How close two ticks of the time axis may be, in pixels, before the second is left out. */
const TICK_GAP = 16;

/** The ticks of the chart's time axis inside a range, at a y each (top = height of 0), none closer than TICK_GAP. */
export function timeTicks(range: [number, number], height: number): Tick[] {
  const ticks: Tick[] = [];
  for (const [seconds, label] of TIME_TICKS) {
    if (seconds < range[0] || seconds > range[1]) continue;
    const at = yOfSeconds(seconds, range, height);
    const last = ticks.at(-1);
    if (last && last.at - at < TICK_GAP) continue;
    ticks.push({ at, label });
  }
  return ticks;
}

/** Where a time falls on the chart, on a log scale: the range's longest at the top (0), its shortest at `height`. */
export function yOfSeconds(seconds: number, range: [number, number], height: number): number {
  const low = Math.log10(range[0]);
  const high = Math.log10(range[1]);
  const at = Math.log10(Math.max(range[0], Math.min(range[1], seconds)));
  return height - ((at - low) / (high - low || 1)) * height;
}

/** Each execution as a dot: across by when it started over the last `days` to `now`, up by how long it took. */
export function chartDots(
  executions: PageExecution[],
  size: { width: number; height: number; days: number; now: number },
): Dot[] {
  const from = size.now - size.days * MS_PER_DAY;
  const range = timeRange(executions, size.now);
  return executions
    .filter((execution) => execution.start)
    .map((execution) => {
      const started = Date.parse(execution.start ?? "");
      return {
        x: Math.max(0, Math.min(1, (started - from) / (size.now - from))) * size.width,
        y: yOfSeconds(tookSeconds(execution, size.now), range, size.height),
        tone: toneOf(execution.status),
        execution,
      };
    });
}

/** The day ticks under the chart: one a day, fewer when there are many, as '18 Dec'. */
export function dayTicks(days: number, now: number, width: number, most = 8): Tick[] {
  const from = now - days * MS_PER_DAY;
  const every = Math.max(1, Math.ceil(days / most));
  const ticks: Tick[] = [];
  const first = new Date(from);
  first.setUTCHours(0, 0, 0, 0);
  for (let day = first.getTime() + MS_PER_DAY; day < now; day += MS_PER_DAY * every) {
    const when = new Date(day);
    ticks.push({
      at: ((day - from) / (now - from)) * width,
      label: when.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }),
    });
  }
  return ticks;
}

/** When an execution started, as the list says it: '14:02:11' today, else '18 Dec 14:02'. */
export function startedWords(iso: string | null, now = Date.now()): string {
  if (!iso) return "—";
  const when = new Date(iso);
  const isToday = new Date(now).toDateString() === when.toDateString();
  const time = when.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  if (isToday) return time;
  const day = when.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return `${day} ${time.slice(0, 5)}`;
}

/** The share of the longest time listed an execution took, for its bar (at least a sliver). */
export function tookShare(execution: PageExecution, longest: number, now: number): number {
  if (longest <= 0) return 0;
  return Math.max(0.015, Math.min(1, tookSeconds(execution, now) / longest));
}

/** How many of a step's tries failed before the last. */
export function retriesOf(step: StepDetail): number {
  return Math.max(0, step.attempts.length - 1);
}

/** A tab's count of the executions it holds, for its summary line: '12 of 340'. */
export function shownWords(shown: number, tab: ExecutionsTab): string {
  const all = tab.executions.length;
  return shown === all
    ? `${all.toLocaleString("en-US")}`
    : `${shown.toLocaleString("en-US")} of ${all.toLocaleString("en-US")}`;
}
