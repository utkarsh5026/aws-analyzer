/**
 * What the Overview's charts draw, worked out from its page (pure): each day's share of calls that failed, where the
 * last change falls among the days, an axis that ends on a round number, smooth lines through points, each day's
 * average and longest run against the timeout, and the findings split into what to fix first and what can wait.
 */

import type { FunctionPage } from "../api/function";
import type { Finding } from "../blocks/types";
import type { ChartDay } from "./overview";

const PERCENT = 100;
const HEADROOM = 1.15;
const NICE_STEPS = [1, 2, 2.5, 4, 5, 10];
const SMALLEST_TOP = 1;
const TICKS = 4;
const MOST_SHARE = 0.5;

/** One day of the error-rate chart: its date, calls, failed calls, the share that failed (%, null with no calls). */
export interface RateDay {
  day: string;
  calls: number;
  failed: number;
  rate: number | null;
  deploys: string[];
}

/** One day of the run-time chart: its average and longest run (ms; null with no runs). */
export interface RunDay {
  day: string;
  average: number | null;
  longest: number | null;
}

/** The findings as the Overview lists them: warnings to fix first, notes for when there's time. */
export interface FixGroups<T> {
  first: T[];
  later: T[];
}

/** Each day with the share of its calls that failed, in percent. */
export function rateDays(days: ChartDay[]): RateDay[] {
  return days.map((day) => ({ ...day, rate: day.calls ? (day.failed / day.calls) * PERCENT : null }));
}

/** Whether any call failed in the days shown, so the chart draws the error rate rather than only calls. */
export function hasFailures(days: ChartDay[]): boolean {
  return days.some((day) => day.failed > 0);
}

/** The place of the day the function was last changed among `days`, or -1 when it's outside them. */
export function changeIndex(days: { day: string }[], changed: string | null | undefined): number {
  if (!changed) return -1;
  const day = changed.slice(0, 10);
  return days.findIndex((each) => each.day === day);
}

/** The top of an axis: a round number (1, 2, 2.5, 4 or 5 times a power of ten) a little above `largest`. */
export function niceTop(largest: number): number {
  const wanted = Math.max(largest * HEADROOM, SMALLEST_TOP);
  const power = 10 ** Math.floor(Math.log10(wanted));
  const step = NICE_STEPS.find((each) => each * power >= wanted) ?? NICE_STEPS[NICE_STEPS.length - 1];
  return (step ?? 1) * power;
}

/** The values the axis is labelled at, from 0 to `top`, evenly. */
export function axisTicks(top: number): number[] {
  return Array.from({ length: TICKS + 1 }, (_, index) => (top * index) / TICKS);
}

/** An axis label for a percentage: '0%', '2.5%', '10%'. */
export function percentLabel(value: number): string {
  const rounded = Number(value.toFixed(1));
  return `${rounded}%`;
}

/** A smooth SVG path through `points`, each joined to the next by a curve that stays level at both ends. */
export function smoothPath(points: [number, number][]): string {
  return points.reduce((path, [x, y], index) => {
    if (index === 0) return `M${x},${y}`;
    const [previousX, previousY] = points[index - 1] ?? [x, y];
    const middle = (previousX + x) / 2;
    return `${path} C${middle},${previousY} ${middle},${y} ${x},${y}`;
  }, "");
}

/** The days with a value, as runs of neighbours, so a line breaks over a day with no calls. */
export function runsOfDays<T>(values: (T | null)[]): { start: number; values: T[] }[] {
  const runs: { start: number; values: T[] }[] = [];
  values.forEach((value, index) => {
    if (value === null) return;
    const last = runs.at(-1);
    if (last && last.start + last.values.length === index) last.values.push(value);
    else runs.push({ start: index, values: [value] });
  });
  return runs;
}

/** Each day's average and longest run, from CloudWatch's daily numbers, on the same days as the other chart. */
export function runDays(page: FunctionPage, days: { day: string }[]): RunDay[] {
  const usages = page.metrics?.daily ?? [];
  return days.map(({ day }) => {
    const ran = usages.filter((usage) => usage.start.startsWith(day) && usage.invocations);
    if (!ran.length) return { day, average: null, longest: null };
    const calls = ran.reduce((sum, usage) => sum + usage.invocations, 0);
    const time = ran.reduce((sum, usage) => sum + usage.duration_sum, 0);
    return { day, average: time / calls, longest: Math.max(...ran.map((usage) => usage.duration_max ?? 0)) };
  });
}

/** Where each flag's label starts so none overlaps the next (`gap` apart), each as near its centre as fits between
 * `left` and `right`: pushed right past the one before, then back left from the right edge. Flags in `centres` order. */
export function spreadFlags(
  flags: { centre: number; width: number }[],
  left: number,
  right: number,
  gap = 4,
): number[] {
  const starts = flags.map((flag) => Math.min(Math.max(flag.centre - flag.width / 2, left), right - flag.width));
  for (let index = 1; index < starts.length; index++) {
    const before = (starts[index - 1] ?? left) + (flags[index - 1]?.width ?? 0) + gap;
    starts[index] = Math.max(starts[index] ?? left, before);
  }
  for (let index = starts.length - 1; index >= 0; index--) {
    const limit = index === starts.length - 1 ? right : (starts[index + 1] ?? right) - gap;
    starts[index] = Math.max(Math.min(starts[index] ?? left, limit - (flags[index]?.width ?? 0)), left);
  }
  return starts;
}

/** A day as the charts write it: '1 Dec'. */
export function shortDate(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

/** Warnings to fix first, notes for later, each in the order the page gave them. */
export function fixGroups<T extends Pick<Finding, "level">>(findings: T[]): FixGroups<T> {
  return {
    first: findings.filter((finding) => finding.level === "warn"),
    later: findings.filter((finding) => finding.level !== "warn"),
  };
}

/** A sentence for the part of the cost that is most of it ('Log ingestion is 83% of it.'), or '' when none is. */
export function costLead(parts: { label: string; share: number }[]): string {
  const [largest] = parts;
  if (!largest || largest.share < MOST_SHARE) return "";
  return `${largest.label} is ${Math.round(largest.share * PERCENT)}% of it.`;
}
