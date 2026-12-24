/**
 * The CloudWatch Logs pages, none of it asking AWS: their tabs, the search an address holds and the addresses that
 * change it, which of the lines read are shown, the words marked in them, and the log groups found and put in order.
 */

import type { ListedGroup, PageLine, PagePattern } from "../api/logs";
import { typedWords } from "./pasted";
import { pageRoute, routeFor } from "./route";
import { readArgs, type TimeWindow, windowArgs, windowFromArgs } from "./timeWindow";

export const CLOUDWATCH_LOGS = "cloudwatch_logs";
export const LINES_TAB = "lines";
export const REQUEST_TAB = "request";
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
    shows: ["Each error on a timeline, and whether it's new", "Every busy log group's lines together", "Live"],
    reads: "the newest lines, and every error, of up to 25 log groups; reading them is free",
  },
  {
    key: REQUEST_TAB,
    label: "Follow a request",
    about: "Where did this one request go, and where did it fail?",
    shows: ["Its lines from every service, in order", "The time each service took", "The longest silence"],
    reads: "the lines that name its ID, in up to 50 log groups; reading them is free",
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
  /** A stretch of the window read by itself, as moments: what's between them, and nothing else. */
  zoom: Slice | null;
}

/** A stretch of time, as ISO moments. */
export interface Slice {
  start: string;
  end: string;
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
    zoom: args.from && args.to ? { start: args.from, end: args.to } : null,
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
    withoutEmpty({
      since: isDefault ? "" : since,
      until,
      ...filterArgs(search),
      from: search.zoom?.start ?? "",
      to: search.zoom?.end ?? "",
    }),
  );
}

/** The lines of some log groups over the last hour. */
export function groupLinesPage(names: string[]): string {
  return routeFor(CLOUDWATCH_LOGS, LINES_TAB, { groups: names.join(",") });
}

/** Where a search's lines are read from. */
export function linesAddress(search: LogsSearch, now: Date): string {
  const { zoom } = search;
  const read = zoom ? { since: zoom.start, until: zoom.end } : readArgs(search.window, now);
  const args = withoutEmpty({ ...read, ...filterArgs(search) });
  return `api/${CLOUDWATCH_LOGS}/lines?${new URLSearchParams(args).toString()}`;
}

/** Where the errors of as much time before the window a page read are counted. */
export function earlierAddress(search: LogsSearch, { start, end }: Slice): string {
  const { errors: _, ...filters } = filterArgs(search);
  const args = withoutEmpty({ since: start, until: end, ...filters });
  return `api/${CLOUDWATCH_LOGS}/earlier?${new URLSearchParams(args).toString()}`;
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

/** What a service writes about a run itself: Lambda's START, END and REPORT lines. */
export const PLATFORM = "platform";

/**
 * What the lines read are narrowed to on the page itself: one kind of line (a PagePattern's key), a slice of time,
 * the kinds hidden, and whether Lambda's own lines are.
 */
export interface Narrowed {
  pattern: string | null;
  slice: Slice | null;
  hidden: string[];
  hidesPlatform: boolean;
}

export const ALL_LINES: Narrowed = { pattern: null, slice: null, hidden: [], hidesPlatform: false };

/** Whether only one kind of line or one slice of time is looked at. */
export function isPicked({ pattern, slice }: Narrowed): boolean {
  return pattern !== null || slice !== null;
}

export function linesShown(lines: PageLine[], narrowed: Narrowed): PageLine[] {
  const { pattern, slice, hidden, hidesPlatform } = narrowed;
  const from = slice ? Date.parse(slice.start) : 0;
  const to = slice ? Date.parse(slice.end) : 0;
  return lines.filter((line) => {
    if (pattern !== null && line.pattern !== pattern) return false;
    if (pattern === null && (hidden.includes(line.pattern) || (hidesPlatform && line.level === PLATFORM))) return false;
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

/** The search words with a field asked for (or left out) after them: `status:504`, `-path:"/a b"`. */
export function withTerm(words: string, name: string, value: string, { isOut = false } = {}): string {
  const written = /\s/.test(value) ? `"${value}"` : value;
  const term = `${isOut ? "-" : ""}${name}:${written}`;
  const typed = words.trim();
  return ` ${typed} `.includes(` ${term} `) ? typed : `${typed} ${term}`.trim();
}

/** Whether a value can be asked for in the search: a quote in it would end it early, and an empty one says nothing. */
export function isAskable(name: string, value: string): boolean {
  return /^[A-Za-z_@][\w.@-]*$/.test(name) && value !== "" && value.length <= 200 && !/["\n]/.test(value);
}

/** A mark in the list of lines: from here down, not everything a log group wrote was read. */
export interface ReadMark {
  time: string;
  group: string;
  label: string;
  hasErrors: boolean;
}

/** Where each log group cut short stops being whole, the newest first. */
export function readMarks(groups: SearchedLike[]): ReadMark[] {
  return groups
    .filter((group) => group.cut_short && group.covered_from)
    .map((group) => ({
      time: group.covered_from as string,
      group: group.name,
      label: group.label,
      hasErrors: group.has_every_error,
    }))
    .sort((left, right) => Date.parse(right.time) - Date.parse(left.time));
}

interface SearchedLike {
  name: string;
  label: string;
  cut_short: boolean;
  covered_from: string | null;
  has_every_error: boolean;
}

export type PatternOrder = "most" | "rarest";

/** The kinds of line in the order asked, errors first among as many. */
export function patternsInOrder(patterns: PagePattern[], order: PatternOrder): PagePattern[] {
  const way = order === "most" ? -1 : 1;
  const errorsFirst = (each: PagePattern) => (each.level === "error" ? 0 : 1);
  return [...patterns].sort((left, right) => {
    return way * (left.count - right.count) || errorsFirst(left) - errorsFirst(right);
  });
}

export interface SignaturePart {
  text: string;
  /** Whether it stands for what differs from one line to the next. */
  varies: boolean;
}

const VARYING: Record<string, string> = { "<n>": "number", "<id>": "id", "<time>": "time" };

/** A kind of line's shared text, cut where its lines differ. */
export function signatureParts(signature: string): SignaturePart[] {
  return signature
    .split(/(<(?:n|id|time)>)/)
    .filter(Boolean)
    .map((text) => ({ text: VARYING[text] ?? text, varies: text in VARYING }));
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
