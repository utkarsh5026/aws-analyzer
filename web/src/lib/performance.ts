/**
 * What a Lambda function's Performance and Cost tabs work out from its runs (server/lambda_performance.py), none of it
 * asking AWS: the numbers for a stretch of time dragged across the chart, the run times in the server's percentile,
 * and the memory what-if, what another memory size would cost a month and how long its runs might take.
 *
 * The what-if is honest about what it can't know: memory also sets the CPU (a full vCPU at `memory_per_vcpu` MB, in
 * proportion below it), so a run can stay as fast with less memory (it waits on the network) or slow down in
 * proportion (it computes). It shows both ends, and calls the cost an estimate.
 */

import type { CostBasis, PageRun, PerformancePage } from "../api/performance";

const PERCENT = 100;
const MS_PER_SECOND = 1000;
const MB_PER_GB = 1024;
const MILLION = 1_000_000;
const HEADROOM = 1.3;
const NEAR_TIMEOUT = 0.8;
const MEDIAN = 50;
const ONE_IN_TEN = 90;
const ONE_IN_A_HUNDRED = 99;

/** The nearest-rank percentile (q from 0 to 100) of the values, as the server works it out; null without any. */
export function percentile(values: number[], q: number): number | null {
  if (!values.length) return null;
  const ordered = [...values].sort((one, other) => one - other);
  const rank = Math.max(1, Math.ceil((q / PERCENT) * ordered.length));
  return ordered[rank - 1] ?? null;
}

/** The numbers a stretch of runs comes down to; run times are of the runs that finished. */
export interface StretchStats {
  runs: number;
  timeouts: number;
  errors: number;
  cold: number;
  medianMs: number | null;
  p90Ms: number | null;
  longestMs: number | null;
}

function startOf(run: PageRun): number {
  return run.time ? Date.parse(run.time) : Number.NaN;
}

/** The runs that started from `from` to `to` (epoch ms, either order). */
export function runsBetween(runs: PageRun[], from: number, to: number): PageRun[] {
  const low = Math.min(from, to);
  const high = Math.max(from, to);
  return runs.filter((run) => startOf(run) >= low && startOf(run) <= high);
}

/** What a set of runs comes down to: how many, how many timed out, failed or started cold, and their run times. */
export function stretchStats(runs: PageRun[]): StretchStats {
  const finished = runs.filter((run) => run.status !== "timeout").map((run) => run.duration_ms);
  return {
    runs: runs.length,
    timeouts: runs.filter((run) => run.status === "timeout").length,
    errors: runs.filter((run) => run.status === "error").length,
    cold: runs.filter((run) => run.cold).length,
    medianMs: percentile(finished, MEDIAN),
    p90Ms: percentile(finished, ONE_IN_TEN),
    longestMs: finished.length ? Math.max(...finished) : null,
  };
}

/** The memory sizes the slider offers, smallest first: Lambda's usual steps, with the size it has now among them. */
export function memoryChoices(basis: CostBasis, current: number): number[] {
  const sizes = new Set([...basis.memory_steps, current]);
  return [...sizes].filter((size) => size >= basis.least_mb && size <= basis.most_mb).sort((one, other) => one - other);
}

/** The memory to start the slider on: the size worth trying when there is one, else the size it has. */
export function startingMemory(page: PerformancePage): number {
  return page.memory_to_try ?? page.memory_mb;
}

function computeMonthly(billedMs: number, memoryMb: number, basis: CostBasis): number {
  return (billedMs / MS_PER_SECOND) * (memoryMb / MB_PER_GB) * basis.gb_second * basis.month_factor;
}

/** How much more time a run that computes needs at `to` MB than at `from` MB: CPU grows with memory up to one vCPU. */
export function cpuSlowdown(from: number, to: number, basis: CostBasis): number {
  const cpuThen = Math.min(from, basis.memory_per_vcpu);
  const cpuNow = Math.min(to, basis.memory_per_vcpu);
  return cpuNow > 0 ? Math.max(1, cpuThen / cpuNow) : 1;
}

/** How tight a memory size is for the runs read: 'killed' below what a run used, 'tight' with less than 30% room. */
export type MemoryFit = "killed" | "tight" | "fits";

/** What another memory size would mean, from the runs read: cost a month, run times, and whether runs fit in it. */
export interface WhatIf {
  memoryMb: number;
  /** Compute a month at the memory it has now, and at `memoryMb` if runs stay as fast or slow down with the CPU. */
  computeNow: number;
  computeSameSpeed: number;
  computeSlower: number;
  requestsMonthly: number;
  slowdown: number;
  typicalMs: number | null;
  slowestMs: number | null;
  /** A slow run, slowed down with the CPU, comes near or past the timeout. */
  nearTimeout: boolean;
  fit: MemoryFit;
  /** Runs that used more memory than `memoryMb`: Lambda would have killed them. */
  runsKilled: number;
  command: string;
}

function memoryFit(peak: number, memoryMb: number): MemoryFit {
  if (peak > memoryMb) return "killed";
  return peak * HEADROOM > memoryMb ? "tight" : "fits";
}

/**
 * What running the function with `memoryMb` would have meant, a month. The compute it costs now is `measuredMonthly`
 * when given (CloudWatch's month, the Cost tab's Compute line, so both say the same), else the runs read scaled to a
 * month; another size scales it by memory, and by the slowdown for code that computes. The runs read say how much
 * memory runs use and how long they take.
 */
export function memoryWhatIf(page: PerformancePage, memoryMb: number, measuredMonthly: number | null = null): WhatIf {
  const { basis, runs } = page;
  const billedMs = runs.reduce((sum, run) => sum + run.billed_ms, 0);
  const slowdown = cpuSlowdown(page.memory_mb, memoryMb, basis);
  const computeNow = measuredMonthly ?? computeMonthly(billedMs, page.memory_mb, basis);
  const sizeShare = memoryMb / page.memory_mb;
  const finished = runs.filter((run) => run.status !== "timeout").map((run) => run.duration_ms);
  const typical = percentile(finished, MEDIAN);
  const slowest = percentile(finished, ONE_IN_A_HUNDRED);
  const slowestSlowed = slowest === null ? null : slowest * slowdown;
  const timeoutMs = page.timeout_s * MS_PER_SECOND;
  return {
    memoryMb,
    computeNow,
    computeSameSpeed: computeNow * sizeShare,
    computeSlower: computeNow * sizeShare * slowdown,
    requestsMonthly: (runs.length / MILLION) * basis.request_million * basis.month_factor,
    slowdown,
    typicalMs: typical,
    slowestMs: slowestSlowed,
    nearTimeout: slowestSlowed !== null && slowestSlowed >= NEAR_TIMEOUT * timeoutMs,
    fit: memoryFit(page.memory_peak_mb, memoryMb),
    runsKilled: runs.filter((run) => run.used_mb > memoryMb).length,
    command: `aws lambda update-function-configuration ${basis.cli} --memory-size ${memoryMb}`,
  };
}

/** A share in words: '+12%', '−40%', 'the same'. */
export function changeWords(now: number, then: number): string {
  if (!then) return "";
  const change = (now - then) / then;
  if (Math.abs(change) < 0.005) return "the same";
  const sign = change > 0 ? "+" : "−";
  return `${sign}${Math.round(Math.abs(change) * PERCENT)}%`;
}

/** A run time in words: '850 ms', '4.81 s', '—'. */
export function runTime(ms: number | null): string {
  if (ms === null) return "—";
  if (ms < MS_PER_SECOND) return `${Math.round(ms)} ms`;
  return `${(ms / MS_PER_SECOND).toFixed(2)} s`;
}

/** Dollars a month: '$12.40', '<$0.01'. */
export function dollars(amount: number): string {
  if (amount === 0) return "$0";
  if (amount < 0.01) return "<$0.01";
  return `$${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** The tallest bin, so every bin's bar is drawn against it. */
export function tallestBin(bins: { runs: number }[]): number {
  return Math.max(0, ...bins.map((bin) => bin.runs));
}

/** How much slower (positive) or faster the typical run is than before, as a share, or null with nothing to compare. */
export function typicalChange(now: number | null, before: number | null | undefined): number | null {
  if (now === null || !before) return null;
  return (now - before) / before;
}

/** The newest run that hit the timeout, to open in the Logs tab, or null when none did. */
export function newestTimeout(runs: PageRun[]): PageRun | null {
  const hung = runs.filter((run) => run.status === "timeout" && run.time);
  hung.sort((a, b) => Date.parse(b.time ?? "") - Date.parse(a.time ?? ""));
  return hung[0] ?? null;
}

/** One memory size on the what-if's chart: compute a month if runs stay as fast, and if they slow with the CPU. */
export interface CurvePoint {
  memoryMb: number;
  fast: number;
  slow: number;
}

const CHART_REACH = 3;
const CHART_LEAST_TOP = 2048;

/** The what-if worked out at each size offered up to three times what it has (2 GB at least), for its chart. */
export function memoryCurve(page: PerformancePage, choices: number[], measured: number | null): CurvePoint[] {
  const most = Math.max(page.memory_mb * CHART_REACH, CHART_LEAST_TOP);
  return choices
    .filter((memoryMb) => memoryMb <= most)
    .map((memoryMb) => {
      const whatIf = memoryWhatIf(page, memoryMb, measured);
      return { memoryMb, fast: whatIf.computeSameSpeed, slow: whatIf.computeSlower };
    });
}

/** A memory size as an axis label: '128', '1 GB', '1.5 GB'. */
export function memoryLabel(memoryMb: number): string {
  if (memoryMb < 1024) return String(memoryMb);
  const gb = memoryMb / 1024;
  return `${Number.isInteger(gb) ? gb : gb.toFixed(1)} GB`;
}
