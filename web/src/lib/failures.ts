/**
 * The Failures tab of a state machine's page, pure: where it's read, the kind of failure its address picks, where a
 * kind of failure and an execution's step are opened from it, the chart's window and what falls where on it, and the
 * commands that redrive the executions behind one kind of failure.
 */

import type { FailureCase, FailuresTab, MachineDay } from "../api/stepfunctions";
import { type DayWindow, dayQuery, windowEnd } from "./dayWindow";
import { FAILURES_TAB, machinePage, STEPFUNCTIONS } from "./machinePage";

const MS_PER_DAY = 86_400_000;

/** Where a state machine's failures are read. */
export function failuresAddress(name: string, days: DayWindow): string {
  return `api/${STEPFUNCTIONS}/failures/${encodeURIComponent(name)}?${new URLSearchParams(dayQuery(days))}`;
}

/** The Failures tab with one kind of failure picked (by its key). */
export function failureRoute(name: string, key: string, days: DayWindow): string {
  return machinePage(name, FAILURES_TAB, days, { cause: key });
}

/** The kind of failure the address picks, else the one to start with. */
export function pickedCase(cases: FailureCase[], key: string): FailureCase | undefined {
  return cases.find((each) => each.key === key) ?? cases[0];
}

/** The chart's window in ms: from the first UTC day CloudWatch counted or the window's start, to when it was read or its last day's end. */
export function chartWindow(tab: Pick<FailuresTab, "since" | "read_at" | "daily" | "until">): [number, number] {
  const first = tab.daily[0];
  const start = Date.parse(tab.since);
  const from = first ? Math.min(start, Date.parse(`${first.day}T00:00:00Z`)) : start;
  return [from, windowEnd(tab.until, Date.parse(tab.read_at))];
}

/** Where a moment falls in a window, 0 to 1. */
export function placeIn(window: [number, number], moment: number): number {
  const [from, until] = window;
  return Math.max(0, Math.min(1, (moment - from) / (until - from || 1)));
}

/** A UTC day of the window: where its bar starts and ends, 0 to 1 (today's ends at the present). */
export function daySpan(window: [number, number], day: MachineDay): [number, number] {
  const from = Date.parse(`${day.day}T00:00:00Z`);
  return [placeIn(window, from), placeIn(window, from + MS_PER_DAY)];
}

/** The commands that redrive the executions behind a kind of failure, a line each; '' when none can be. */
export function redriveCommands(failure: FailureCase): string {
  return failure.executions
    .map((execution) => execution.redrive)
    .filter(Boolean)
    .join("\n");
}
