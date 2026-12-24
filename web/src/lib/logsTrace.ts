/**
 * Following one request, none of it asking AWS: the Follow a request tab's address, whether a search is a request's
 * ID, where each line falls on the request's own clock, and the requests that failed among lines read.
 */

import type { PageLine, TracePage } from "../api/logs";
import { CLOUDWATCH_LOGS, REQUEST_TAB } from "./logsPage";
import { routeFor } from "./route";
import { readArgs, type TimeWindow, windowArgs, windowFromArgs } from "./timeWindow";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const XRAY_RE = /^1-[0-9a-f]{8}-[0-9a-f]{24}$/i;
const LONG_ID_RE = /^(?=.*\d)(?=.*[a-z])[\w=-]{16,}$/i;
export const DEFAULT_TRACE_SINCE = "24h";

/** The request a tab follows: its ID, and the line it was picked from or the time to look in. */
export interface RequestAsked {
  id: string;
  at: string;
  group: string;
  window: TimeWindow;
}

const LAST_DAY: TimeWindow = { kind: "recent", since: DEFAULT_TRACE_SINCE };

export function requestFromArgs(args: Record<string, string>, now: Date): RequestAsked {
  return {
    id: args.id ?? "",
    at: args.at ?? "",
    group: args.group ?? "",
    window: windowFromArgs(args, now, DEFAULT_TRACE_SINCE, { allowDays: false }),
  };
}

function askedArgs({ id, at, group }: RequestAsked, time: Record<string, string>): Record<string, string> {
  const args = at ? { id, at, group } : { id, ...time };
  return Object.fromEntries(Object.entries(args).filter(([, value]) => value));
}

export function requestPage(asked: RequestAsked): string {
  const time = windowArgs(asked.window);
  const isDefault = time.since === DEFAULT_TRACE_SINCE;
  return routeFor(CLOUDWATCH_LOGS, REQUEST_TAB, askedArgs(asked, isDefault ? {} : time));
}

/** Where a line's request is followed, '' for a line that names none. */
export function lineRequestPage(line: PageLine): string {
  if (!line.request_id) return "";
  return requestPage({ id: line.request_id, at: line.time, group: line.group, window: LAST_DAY });
}

export function traceAddress(asked: RequestAsked, now: Date): string {
  return `api/${CLOUDWATCH_LOGS}/trace?${new URLSearchParams(askedArgs(asked, readArgs(asked.window, now))).toString()}`;
}

/** Following an ID typed or pasted, over the last day. */
export function idRequestPage(id: string): string {
  return requestPage({ id, at: "", group: "", window: LAST_DAY });
}

/** The request ID a search is, '' when it's anything else. */
export function requestIdOf(words: string): string {
  const typed = words.trim().replace(/^"(.*)"$/, "$1");
  return [UUID_RE, XRAY_RE, LONG_ID_RE].some((shape) => shape.test(typed)) ? typed : "";
}

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;

/** A length of time as short as it reads: '240 ms', '1.2 s', '29 s', '2m 05s'. */
export function spanWords(milliseconds: number): string {
  if (milliseconds < MS_PER_SECOND) return `${Math.round(milliseconds)} ms`;
  const seconds = milliseconds / MS_PER_SECOND;
  if (seconds < 10) return `${seconds.toFixed(1)} s`;
  if (seconds < SECONDS_PER_MINUTE) return `${Math.round(seconds)} s`;
  const whole = Math.round(seconds);
  return `${Math.floor(whole / SECONDS_PER_MINUTE)}m ${String(whole % SECONDS_PER_MINUTE).padStart(2, "0")}s`;
}

/** The request's own clock: when it began and how long its lines go on, in ms. */
export function traceClock(page: TracePage): { began: number; length: number } {
  const first = page.lines[0];
  const last = page.lines[page.lines.length - 1];
  if (!first || !last) return { began: 0, length: 0 };
  const began = Date.parse(first.time);
  return { began, length: Date.parse(last.time) - began };
}

/** How far through the request a moment is, 0 to 100. */
export function placeOnClock(iso: string, { began, length }: { began: number; length: number }): number {
  if (!length) return 0;
  return Math.min(100, Math.max(0, ((Date.parse(iso) - began) / length) * 100));
}

const STEPS_MS = [
  1, 2, 5, 10, 20, 50, 100, 200, 500, 1_000, 2_000, 5_000, 10_000, 15_000, 30_000, 60_000, 120_000, 300_000, 600_000,
  1_800_000, 3_600_000, 7_200_000, 21_600_000, 43_200_000, 86_400_000,
];
const TICKS_MOST = 7;

/** Round moments along the request's clock, in ms from its start. */
export function clockTicks(length: number): number[] {
  const step = STEPS_MS.find((each) => length / each <= TICKS_MOST) ?? length;
  if (!length || !step) return [0];
  return Array.from({ length: Math.floor(length / step) + 1 }, (_, index) => index * step);
}

/** Time worth pointing out between two lines: a second or more, and a tenth of the request. */
export function pauseBefore(line: PageLine, before: PageLine | undefined, length: number): number {
  if (!before) return 0;
  const pause = Date.parse(line.time) - Date.parse(before.time);
  return pause >= MS_PER_SECOND && pause >= length / 10 ? pause : 0;
}

const FAILED_SHOWN = 12;

/** The newest error of each request that failed among some lines, newest first. */
export function failedRequests(lines: PageLine[]): PageLine[] {
  const seen = new Set<string>();
  const failed = lines.filter((line) => {
    if (line.level !== "error" || !line.request_id || seen.has(line.request_id)) return false;
    seen.add(line.request_id);
    return true;
  });
  return failed.slice(0, FAILED_SHOWN);
}
