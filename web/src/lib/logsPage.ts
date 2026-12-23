/**
 * The CloudWatch Logs pages, none of it asking AWS: their tabs, the search an address holds and the addresses that
 * change it, which of the lines read are shown, the words marked in them, and the log groups found and put in order.
 */

import type { ListedGroup, PageLine } from "../api/logs";
import { typedWords } from "./pasted";
import { pageRoute, routeFor } from "./route";
import { readArgs, type TimeWindow, windowArgs, windowFromArgs } from "./timeWindow";

export const CLOUDWATCH_LOGS = "cloudwatch_logs";
export const LINES_TAB = "lines";
export const GROUPS_TAB = "groups";
export const DEFAULT_SINCE = "1h";
/** Lines drawn before "Show more". */
export const LINES_SHOWN = 150;
/** Lines kept while Live runs: past it the oldest are dropped, so an hour of it doesn't slow the page. */
export const LINES_KEPT = 2_000;
export const GROUP_COLOURS = 8;

export interface LogsTab {
  key: string;
  label: string;
  /** What the tab answers, in one sentence: its hover card's first line. */
  about: string;
  shows: string[];
  reads: string;
}

export const LOGS_TABS: LogsTab[] = [
  {
    key: LINES_TAB,
    label: "Lines",
    about: "What did anything I run just write, and what keeps failing?",
    shows: ["The newest lines of every busy log group, together", "The same error counted once", "Live"],
    reads: "the newest lines of up to 25 log groups; reading them is free",
  },
  {
    key: GROUPS_TAB,
    label: "Log groups",
    about: "Which log groups are there, and what do they cost?",
    shows: ["What each keeps, and for how long", "A week of what each was sent", "The ones that keep lines for ever"],
    reads: "the region's log groups and two CloudWatch metrics for each",
  },
];

/** The tab named `key`, the lines for one there isn't. */
export function logsTabOf(key: string): LogsTab {
  return LOGS_TABS.find((tab) => tab.key === key) ?? (LOGS_TABS[0] as LogsTab);
}

/** What the Lines page is searching for, as its address holds it. */
export interface LogsSearch {
  window: TimeWindow;
  words: string;
  errorsOnly: boolean;
  /** A kind of log group ('lambda'), '' for any. */
  kind: string;
  /** The log groups named; none means the busiest. */
  groups: string[];
}

function namesOf(text: string): string[] {
  return [...new Set(text.split(",").map((name) => name.trim()))].filter(Boolean);
}

/** The search an address asks for: the last hour of the busiest log groups when it asks for nothing. */
export function searchFromArgs(args: Record<string, string>, now: Date): LogsSearch {
  return {
    window: windowFromArgs(args, now, DEFAULT_SINCE, { allowDays: false }),
    words: args.q ?? "",
    errorsOnly: args.errors === "true",
    kind: args.kind ?? "",
    groups: namesOf(args.groups ?? ""),
  };
}

function filterArgs(search: LogsSearch): Record<string, string> {
  return {
    q: search.words.trim(),
    errors: search.errorsOnly ? "true" : "",
    kind: search.groups.length ? "" : search.kind,
    groups: search.groups.join(","),
  };
}

function withoutEmpty(args: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(args).filter(([, value]) => value));
}

/** The address of a search, with nothing in it for what's left as it is. */
export function linesPage(search: LogsSearch): string {
  const { since = "", until = "" } = windowArgs(search.window);
  const isDefault = search.window.kind === "recent" && since === DEFAULT_SINCE;
  return routeFor(
    CLOUDWATCH_LOGS,
    LINES_TAB,
    withoutEmpty({ since: isDefault ? "" : since, until, ...filterArgs(search) }),
  );
}

/** The lines of some log groups over the last hour. */
export function groupLinesPage(names: string[]): string {
  return routeFor(CLOUDWATCH_LOGS, LINES_TAB, { groups: names.join(",") });
}

/** Where a search's lines are read from. */
export function linesAddress(search: LogsSearch, now: Date): string {
  const args = withoutEmpty({ ...readArgs(search.window, now), ...filterArgs(search) });
  return `api/${CLOUDWATCH_LOGS}/lines?${new URLSearchParams(args).toString()}`;
}

/** Where a search's new lines are followed. */
export function liveLinesAddress(search: LogsSearch): string {
  return `api/live/${CLOUDWATCH_LOGS}/lines?${new URLSearchParams(withoutEmpty(filterArgs(search))).toString()}`;
}

export function aroundAddress(line: PageLine): string {
  const args = { group: line.group, stream: line.stream, at: line.time };
  return `api/${CLOUDWATCH_LOGS}/around?${new URLSearchParams(args).toString()}`;
}

export interface RunLink {
  label: string;
  href: string;
}

/**
 * Where a Lambda line leads: its whole run when it names its request, else its function's runs (Lambda writes an
 * unhandled error without the request); null for a line of anything else.
 */
export function runLink(line: PageLine): RunLink | null {
  if (!line.function) return null;
  const tab = { tab: "logs" };
  const args = line.request_id ? { ...tab, request: line.request_id } : tab;
  const href = pageRoute("lambda_functions", "function", line.function, args);
  return { label: line.request_id ? "The whole run" : "Its function's runs", href };
}

/** `name` put among the log groups searched, or taken out when it's there. */
export function toggleGroup(groups: string[], name: string): string[] {
  return groups.includes(name) ? groups.filter((each) => each !== name) : [...groups, name];
}

/** What the lines read are narrowed to on the page itself: a problem, or a slice of time. */
export interface Narrowed {
  problem: number | null;
  slice: { start: string; end: string } | null;
}

export const ALL_LINES: Narrowed = { problem: null, slice: null };

export function linesShown(lines: PageLine[], narrowed: Narrowed): PageLine[] {
  const { problem, slice } = narrowed;
  const from = slice ? Date.parse(slice.start) : 0;
  const to = slice ? Date.parse(slice.end) : 0;
  return lines.filter((line) => {
    if (problem !== null && line.problem !== problem) return false;
    if (!slice) return true;
    const at = Date.parse(line.time);
    return at >= from && at <= to;
  });
}

/** Live's new lines put before the ones held, each once, the oldest past LINES_KEPT dropped. */
export function withNewLines(held: PageLine[], fresh: PageLine[]): PageLine[] {
  const ids = new Set(held.map((line) => line.id));
  const added = fresh.filter((line) => !ids.has(line.id));
  if (!added.length) return held;
  const newestFirst = (left: PageLine, right: PageLine) => Date.parse(right.time) - Date.parse(left.time);
  return [...added, ...held].sort(newestFirst).slice(0, LINES_KEPT);
}

export interface TextPart {
  text: string;
  isMarked: boolean;
}

/** A line's text cut where the words searched for are, in any case, so they can be marked. */
export function markedParts(text: string, words: string[]): TextPart[] {
  const wanted = words.filter(Boolean).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!wanted.length) return [{ text, isMarked: false }];
  const pieces = text.split(new RegExp(`(${wanted.join("|")})`, "gi"));
  return pieces.map((piece, index) => ({ text: piece, isMarked: index % 2 === 1 })).filter((part) => part.text);
}

/** Which of the group colours each log group read gets, by its place among them. */
export function groupColours(names: string[]): Map<string, number> {
  return new Map(names.map((name, index) => [name, index % GROUP_COLOURS]));
}

const PAD = 2;

/** A line's time as the list shows it, on the reader's clock: '14:02:07', with the day before it on another day. */
export function lineTime(iso: string, now: Date): string {
  const at = new Date(iso);
  const clock = [at.getHours(), at.getMinutes(), at.getSeconds()].map((part) => String(part).padStart(PAD, "0"));
  const day = at.toDateString() === now.toDateString() ? "" : `${at.getMonth() + 1}/${at.getDate()} `;
  return `${day}${clock.join(":")}`;
}

export type GroupOrder = "cost" | "stored" | "lines" | "name";

function amountOf(group: ListedGroup, order: GroupOrder): number {
  if (order === "stored") return group.stored_bytes;
  if (order === "lines") return group.lines ?? -1;
  return group.monthly_cost ?? group.storage_cost;
}

/** The log groups whose name holds every word typed, of a kind ('' for any), the most first or by name. */
export function listedGroups(
  groups: ListedGroup[],
  { words, kind, order }: { words: string; kind: string; order: GroupOrder },
): ListedGroup[] {
  const wanted = typedWords(words);
  const found = groups.filter(
    (group) => (!kind || group.kind === kind) && wanted.every((word) => group.name.toLowerCase().includes(word)),
  );
  const byName = (left: ListedGroup, right: ListedGroup) => left.name.localeCompare(right.name);
  if (order === "name") return found.sort(byName);
  return found.sort((left, right) => amountOf(right, order) - amountOf(left, order) || byName(left, right));
}

/** How long a log group keeps its lines, in words. */
export function keptWords(days: number | null): string {
  if (days === null) return "For ever";
  return `${days.toLocaleString("en-US")} ${days === 1 ? "day" : "days"}`;
}
