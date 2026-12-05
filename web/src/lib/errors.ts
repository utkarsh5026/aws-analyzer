/**
 * The Errors tab's logic, pure: the chart's columns and each cause's lane of dots from an ErrorsPage, the deploys
 * the chart marks, how many lines each cause logged in a range picked by dragging across the chart, and the
 * addresses the tab reads. Nothing here touches the page or the network.
 */

import type { ErrorsPage, PageCause } from "../api/errors";
import { dayOf, readArgs, type TimeWindow, windowFromArgs } from "./timeWindow";

export const DEFAULT_WINDOW = "24h";
const HOUR_SECONDS = 3600;
const MS_PER_SECOND = 1000;

/** A column of the chart: its place, when it starts, and CloudWatch's calls and failed calls in it. */
export interface Column {
  index: number;
  start: string;
  calls: number;
  failed: number;
}

/** A dot in a cause's lane: the column, the lane (the cause's place in the list) and how many lines it logged. */
export interface LaneDot {
  index: number;
  lane: number;
  lines: number;
}

/** A deploy the chart marks: the column it falls in and what to call it ('v7', 'changed'). */
export interface DeployMark {
  index: number;
  label: string;
  at: string;
}

/** Columns from `from` to `to`, both included, as a drag across the chart picks them. */
export interface ColumnRange {
  from: number;
  to: number;
}

/** A cause as the triage list shows it: the cause, its lines in the range picked (all of them without one). */
export interface CauseRow {
  cause: PageCause;
  lane: number;
  lines: number;
}

/** The chart's columns, with no counts as zero. */
export function chartColumns(page: ErrorsPage): Column[] {
  const { starts, calls, failed } = page.chart;
  return starts.map((start, index) => ({ index, start, calls: calls?.[index] ?? 0, failed: failed?.[index] ?? 0 }));
}

/** A dot for each column a cause logged a line in. */
export function laneDots(page: ErrorsPage): LaneDot[] {
  const dots: LaneDot[] = [];
  page.chart.lanes.forEach((counts, lane) => {
    counts.forEach((lines, index) => {
      if (lines > 0) dots.push({ index, lane, lines });
    });
  });
  return dots;
}

/** A range with its ends in order, whichever way the drag went. */
export function orderedRange(first: number, second: number): ColumnRange {
  return first <= second ? { from: first, to: second } : { from: second, to: first };
}

/** The lines in `counts` (one per column) inside the range, or all of them without one. */
export function linesIn(counts: number[], range: ColumnRange | null): number {
  const picked = range ? counts.slice(range.from, range.to + 1) : counts;
  return picked.reduce((total, lines) => total + lines, 0);
}

/** Each cause with its lines in the range, in the order the server sent them (still failing first). */
export function causeRows(page: ErrorsPage, range: ColumnRange | null): CauseRow[] {
  return page.causes.map((cause, lane) => ({ cause, lane, lines: linesIn(page.chart.lanes[lane] ?? [], range) }));
}

/** CloudWatch's failed calls inside the range, or in the whole window without one. */
export function failedIn(page: ErrorsPage, range: ColumnRange | null): number {
  return linesIn(page.chart.failed ?? [], range);
}

/** The column a moment falls in, or null outside the chart. */
export function columnOf(page: ErrorsPage, moment: string): number | null {
  const first = page.chart.starts[0];
  if (first === undefined) return null;
  const seconds = (Date.parse(moment) - Date.parse(first)) / MS_PER_SECOND;
  const index = Math.floor(seconds / page.chart.period);
  return index >= 0 && index < page.chart.starts.length ? index : null;
}

/**
 * The deploys inside the chart: each published version by when it was published, and the function's last change
 * when no version was published then (an update to $LATEST).
 */
export function deployMarks(page: ErrorsPage): DeployMark[] {
  const marks: DeployMark[] = [];
  for (const version of page.versions) {
    const index = version.last_modified ? columnOf(page, version.last_modified) : null;
    if (index !== null && version.last_modified)
      marks.push({ index, label: `v${version.version}`, at: version.last_modified });
  }
  const changed = page.function.last_modified;
  const changedAt = changed ? columnOf(page, changed) : null;
  const isOwnChange = changedAt !== null && !marks.some((mark) => mark.index === changedAt);
  if (isOwnChange && changed) marks.push({ index: changedAt, label: "changed", at: changed });
  return marks;
}

/** A column's start as its axis shows it: the time for hourly columns, the day for daily ones. */
export function columnLabel(start: string, period: number): string {
  const when = new Date(start);
  if (period <= HOUR_SECONDS) return when.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return when.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/** What a range covers, in words: '14:00 to 17:00'. */
export function rangeLabel(columns: Column[], range: ColumnRange, period: number): string {
  const first = columns[range.from];
  const last = columns[range.to];
  if (!first || !last) return "";
  const end = new Date(Date.parse(last.start) + period * MS_PER_SECOND).toISOString();
  return `${columnLabel(first.start, period)} to ${columnLabel(end, period)}`;
}

/** The tone a cause's state pill gets: new is bad, still failing a warning, stopped quiet. */
export function stateTone(state: string): string {
  if (state === "new") return "bad";
  if (state === "still failing") return "warn";
  return "";
}

/** The window the address asks for (since=, until=), the last 24 hours when it asks for none it can read. */
export function windowOf(args: Record<string, string>, now: Date): TimeWindow {
  return windowFromArgs(args, now, DEFAULT_WINDOW, { allowDays: false });
}

/** The picked cause's place in the list, from the address's text, kept inside the list. */
export function pickedCause(text: string | undefined, count: number): number {
  const place = Number.parseInt(text ?? "", 10);
  return Number.isInteger(place) && place >= 0 && place < count ? place : 0;
}

/** Where the tab reads a function's errors. */
export function errorsAddress(name: string, window: TimeWindow, now: Date): string {
  const query = new URLSearchParams(readArgs(window, now));
  return `/api/lambda_functions/functions/${encodeURIComponent(name)}/errors?${query}`;
}

/** The days the function was deployed (each version published, and its last change), for the time picker. */
export function deployDays(page: ErrorsPage): { day: string; label: string }[] {
  const labels = new Map<string, string[]>();
  const add = (at: string | null | undefined, label: string) => {
    if (!at) return;
    const day = dayOf(Date.parse(at));
    labels.set(day, [...(labels.get(day) ?? []), label]);
  };
  for (const version of page.versions) add(version.last_modified, `v${version.version}`);
  add(page.function.last_modified, "changed");
  return [...labels].map(([day, names]) => ({ day, label: `deployed ${names.join(", ")}` }));
}

/** Where the tab reads the lines around the line a cause fails at. */
export function sourceAddress(name: string, file: string, line: number): string {
  const query = new URLSearchParams({ file, line: String(line) });
  return `/api/lambda_functions/functions/${encodeURIComponent(name)}/source?${query}`;
}

/** Where the tab reads one run, through the Logs tab's read: the last day searched for its request ID. */
export function runAddress(name: string, requestId: string): string {
  return `/api/lambda_functions/runs?${new URLSearchParams({ name, request_id: requestId })}`;
}

/** What the Errors tab's strip counts: events lost, causes still failing, and when the newest error line was. */
export interface ErrorsTally {
  lost: number;
  stillFailing: number;
  lastError: string | null;
}

const ENDED_STATE = "stopped";

/** The numbers the Errors tab's strip shows, from the page as read. */
export function errorsTally(page: ErrorsPage): ErrorsTally {
  const lost = page.fates.filter((fate) => fate.outcome === "lost").reduce((sum, fate) => sum + (fate.count ?? 0), 0);
  const stillFailing = page.causes.filter((cause) => cause.state !== ENDED_STATE).length;
  const lasts = page.causes.map((cause) => cause.last).filter(Boolean);
  lasts.sort();
  return { lost, stillFailing, lastError: lasts.at(-1) ?? null };
}
