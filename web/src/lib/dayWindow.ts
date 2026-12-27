/**
 * The window of a page that reads its numbers a day at a time (a VPC, a queue, an ECS service, ...), pure: so many
 * days, up to now or up to a day that's gone (`DayWindow`), which is also what such a page sends back about itself.
 * It's read from and written to the address as every other window is (since=, until=), asked of the server as days=
 * and until=, handed to the time picker, and said in words. An older address's days= is still read. Nothing here
 * touches the page or the network.
 */

import {
  addDays,
  dayOf,
  dayWords,
  type TimeWindow,
  type WindowLimits,
  windowArgs,
  windowDays,
  windowFromArgs,
} from "./timeWindow";

/** So many days, the last being `until` (a UTC day, included), or the ones up to now without it. */
export interface DayWindow {
  days: number;
  until?: string | null;
}

/** How far a page can look, and how many days it reads when the address asks for none. */
export interface DayLimits extends WindowLimits {
  usualDays: number;
}

const CLOUDWATCH_KEEPS_DAYS = 455;
const WHOLE_NUMBER_RE = /^\d+$/;

/** A page's limits: `usualDays` when nothing is asked, `mostDays` at a time, as far back as CloudWatch keeps. */
export function dayLimits(
  clock: DayLimits["clock"],
  usualDays: number,
  mostDays: number,
  keepsDays = CLOUDWATCH_KEEPS_DAYS,
): DayLimits {
  return { clock, usualDays, mostDays, keepsDays };
}

function within(days: number, limits: DayLimits): number {
  return Math.min(limits.mostDays, Math.max(1, Math.ceil(days)));
}

/** A picked window as days: a stretch in whole days, a range by its count and its last day. */
export function dayWindowOf(window: TimeWindow, limits: DayLimits): DayWindow {
  const days = within(windowDays(window), limits);
  return window.kind === "span" ? { days, until: window.to } : { days };
}

/** The window an address asks for: since= and until=, an older address's days=, else the page's usual one. */
export function askedDays(args: Record<string, string>, limits: DayLimits, now = new Date()): DayWindow {
  const older = args.days ?? "";
  if (!args.since && WHOLE_NUMBER_RE.test(older)) {
    const days = Number(older);
    return { days: days >= 1 && days <= limits.mostDays ? days : limits.usualDays };
  }
  return dayWindowOf(windowFromArgs(args, now, `${limits.usualDays}d`, { allowDays: false }), limits);
}

/** The window as the time picker takes it. */
export function pickedWindow({ days, until }: DayWindow): TimeWindow {
  if (until) return { kind: "span", from: addDays(until, 1 - days), to: until };
  return { kind: "recent", since: `${days}d` };
}

/** The window as the address keeps it, only what's asked: nothing for the page's usual days. */
export function dayArgs(window: DayWindow, usualDays: number): Record<string, string> {
  if (!window.until && window.days === usualDays) return {};
  const { since = "", until = "" } = windowArgs(pickedWindow(window));
  return until ? { since, until } : { since };
}

/** The window options of an address as they are, for a link that stays in the same window. */
export function keptWindow(args: Record<string, string>): Record<string, string> {
  return Object.fromEntries(["since", "until", "days"].flatMap((key) => (args[key] ? [[key, args[key]]] : [])));
}

/** What the server is asked for. */
export function dayQuery({ days, until }: DayWindow): Record<string, string> {
  return until ? { days: String(days), until } : { days: String(days) };
}

/** Whether the window ended before today, so its numbers aren't about now. */
export function isOver({ until }: DayWindow, now = new Date()): boolean {
  return Boolean(until) && (until ?? "") < dayOf(now);
}

/** Where a chart of a window whose last day is `until` ends, in ms: the end of its last day, or `now` for one that reaches it. */
export function windowEnd(until: string | null | undefined, now: number): number {
  return until && until < dayOf(now) ? Date.parse(`${addDays(until, 1)}T00:00:00Z`) : now;
}

function countWords(days: number): string {
  return `${days} day${days === 1 ? "" : "s"}`;
}

/** A window where a label says how long it is: '7 days', '7 days to Nov 9' for one that's over, 'Nov 9' for a day. */
export function daysWords(window: DayWindow, now = new Date()): string {
  if (!isOver(window, now)) return countWords(window.days);
  const last = dayWords(window.until ?? "", now);
  return window.days === 1 ? last : `${countWords(window.days)} to ${last}`;
}

/** A window as what happened in it is said: 'in 7 days', 'in the 7 days to Nov 9' for one that's over, 'on Nov 9'. */
export function inDays(window: DayWindow, now = new Date()): string {
  if (!isOver(window, now)) return `in ${daysWords(window, now)}`;
  return window.days === 1 ? `on ${daysWords(window, now)}` : `in the ${daysWords(window, now)}`;
}

/** A window as a sentence says it: 'the last 7 days', 'the 7 days to Nov 9' for one that's over, 'Nov 9' for a day. */
export function lastDays(window: DayWindow, now = new Date()): string {
  if (!isOver(window, now)) return window.days === 1 ? "the last day" : `the last ${countWords(window.days)}`;
  return window.days === 1 ? daysWords(window, now) : `the ${daysWords(window, now)}`;
}

/** A window where there's room for two words, a column's heading: '7 days', 'to Nov 9' for one that's over, 'Nov 9'. */
export function shortDays(window: DayWindow, now = new Date()): string {
  if (!isOver(window, now)) return countWords(window.days);
  const last = dayWords(window.until ?? "", now);
  return window.days === 1 ? last : `to ${last}`;
}

/** Whether it's the window a page shows when nothing is asked. */
export function isUsual(window: DayWindow, limits: DayLimits): boolean {
  return !window.until && window.days === limits.usualDays;
}

/** A window as the key what was read for it is kept under. */
export function windowKey({ days, until }: DayWindow): string {
  return `${days}|${until ?? ""}`;
}

/** A link in the page, in the window written as `args`: what the link asks for itself stays. */
export function inWindow(href: string, args: Record<string, string>): string {
  const [path = "", query = ""] = href.split("?");
  const options = new URLSearchParams(query);
  for (const [key, value] of Object.entries(args)) if (!options.has(key)) options.set(key, value);
  const asked = options.toString();
  return asked ? `${path}?${asked}` : path;
}
