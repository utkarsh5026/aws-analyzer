/**
 * Athena and the Glue Data Catalog's pages, the pure side: the tabs (each a page of the service's own, so
 * `#/athena/failures` opens the Failures tab, not the command's report), a table's page (`#/athena/@glue_table/
 * sales.orders`), the window in the address, where a report's call goes on them, and the lists filtered, counted and
 * laid out in time.
 */

import type { AthenaPage, FailureCause, ListedQuery, ListedTable, QueryKind } from "../api/athena";
import type { Action } from "../blocks/types";
import { typedWords } from "./pasted";
import { pageRoute, routeFor } from "./route";
import { readArgs, type TimeWindow, windowArgs, windowFromArgs } from "./timeWindow";

export const ATHENA = "athena";
export const GLUE_TABLE_KIND = "glue_table";
export const OVERVIEW_TAB = "overview";
export const QUERIES_TAB = "queries";
export const COSTS_TAB = "costs";
export const FAILURES_TAB = "failures";
export const TABLES_TAB = "tables";
export const CRAWLERS_TAB = "crawlers";
export const PRICE_TAB = "price";
export const DEFAULT_SINCE = "7d";
const DAY_MS = 86_400_000;

/** One tab: its address, its label and what its hover card says. */
export interface AthenaTab {
  key: string;
  label: string;
  about: string;
  shows: string[];
  reads: string;
}

export const ATHENA_TABS: AthenaTab[] = [
  {
    key: OVERVIEW_TAB,
    label: "Overview",
    about: "Do queries work, what do they cost, and what should I fix first?",
    shows: ["What queries cost a day, and which one costs most", "What to fix first", "Workgroups, bill and crawlers"],
    reads: "Athena's query history and workgroups, the Glue catalog and one S3 listing per table",
  },
  {
    key: QUERIES_TAB,
    label: "Queries",
    about: "What ran, what did each query read, and what did it answer?",
    shows: ["Every query, searched and filtered", "Its SQL, cost, error and saved results", "The Python that runs it"],
    reads: "Athena's query history; a query's saved results when it's picked",
  },
  {
    key: COSTS_TAB,
    label: "Costs",
    about: "Where does the money go, and what would make it cheaper?",
    shows: ["The bill by kind of query, a day at a time", "What to change in the costliest", "Each workgroup's limit"],
    reads: "the bytes each query scanned, at Athena's list prices",
  },
  {
    key: FAILURES_TAB,
    label: "Failures",
    about: "Why do queries fail, and how do I fix them?",
    shows: ["Each cause in plain words, with when it struck", "What to do about it", "The queries it stopped"],
    reads: "the error of each query that failed or hit its workgroup's limit",
  },
  {
    key: TABLES_TAB,
    label: "Tables",
    about: "Which tables hold data, and which are slow and dear to read?",
    shows: ["Every table with how it stands", "Its format, partitions and folder", "What its queries cost"],
    reads: "the Glue Data Catalog and one S3 listing per table",
  },
  {
    key: CRAWLERS_TAB,
    label: "Crawlers",
    about: "Do the crawlers still keep the catalog up to date?",
    shows: ["Each crawler's schedule and last crawl", "Why one failed or stopped", "The command that runs it"],
    reads: "Glue's crawlers and their metrics",
  },
  {
    key: PRICE_TAB,
    label: "Price a query",
    about: "What would this query read and cost, before I run it?",
    shows: ["The most it can scan and cost", "Partitions it doesn't filter on", "The Python that runs it"],
    reads: "the catalog and the folders of the tables it names; it never runs the query",
  },
];

/** The tab named `key`, the Overview for one there isn't. */
export function athenaTabOf(key: string): AthenaTab {
  return ATHENA_TABS.find((tab) => tab.key === key) ?? (ATHENA_TABS[0] as AthenaTab);
}

/** The window an address asks for (since=, until=), the last 7 days when none. */
export function athenaWindow(args: Record<string, string>, now: Date): TimeWindow {
  return windowFromArgs(args, now, DEFAULT_SINCE, { allowDays: false });
}

/** A window as the address keeps it: nothing for the last 7 days. */
export function windowOptions(window: TimeWindow): Record<string, string> {
  if (window.kind === "recent" && window.since === DEFAULT_SINCE) return {};
  const { since = "", until = "" } = windowArgs(window);
  return { since, until };
}

/** A tab of the region's page, with a window's options and its own (a query picked, a filter). */
export function athenaPage(tab = OVERVIEW_TAB, options: Record<string, string> = {}): string {
  return routeFor(ATHENA, tab, options);
}

/** A catalog table's page. */
export function glueTablePage(name: string, options: Record<string, string> = {}): string {
  return pageRoute(ATHENA, GLUE_TABLE_KIND, name, options);
}

/** Where a window's data is read from: `part` is 'overview' or 'tables/<name>'. */
export function athenaAddress(part: string, window: TimeWindow, now: Date): string {
  return `api/${ATHENA}/${part}?${new URLSearchParams(readArgs(window, now)).toString()}`;
}

const TAB_OF_COMMAND: Record<string, string> = {
  overview: OVERVIEW_TAB,
  queries: QUERIES_TAB,
  query: QUERIES_TAB,
  expensive: COSTS_TAB,
  failures: FAILURES_TAB,
  catalog: TABLES_TAB,
  crawlers: CRAWLERS_TAB,
  query_code: PRICE_TAB,
};
const FIRST_ARGUMENT: Record<string, string> = {
  query: "query_id",
  catalog: "database",
  table_info: "table",
  query_code: "sql",
};
const PAGE_NAME: Record<string, string> = { query_id: "query", match: "q" };
const KEPT_OPTIONS = new Set(["since", "until", "status", "workgroup", "database", "query", "q", "sql"]);

function textsOf(action: Action): Record<string, string> {
  const named: Record<string, unknown> = { ...action.kwargs };
  const first = FIRST_ARGUMENT[action.command ?? ""];
  if (first && action.args?.length) named[first] = action.args[0];
  const texts = Object.entries(named).filter(([, value]) => typeof value === "string" || typeof value === "number");
  return Object.fromEntries(texts.map(([name, value]) => [PAGE_NAME[name] ?? name, String(value)]));
}

/**
 * Where an Athena call opens: table_info('sales.orders') -> the table's page, query('<id>') -> that query on the
 * Queries tab, failures() -> the Failures tab, with the window the page is on when the call names none; null for a
 * command line or a call with no place.
 */
export function athenaPageForAction(action: Action, window: Record<string, string> = {}): string | null {
  if (action.cli || !action.command) return null;
  const { table = "", ...texts } = textsOf(action);
  const options = Object.fromEntries(Object.entries(texts).filter(([name]) => KEPT_OPTIONS.has(name)));
  const isWindowed = options.since || options.until;
  const all = isWindowed ? options : { ...window, ...options };
  if (action.command === "table_info") return table ? glueTablePage(table, all) : athenaPage(TABLES_TAB, all);
  const tab = TAB_OF_COMMAND[action.command];
  return tab ? athenaPage(tab, all) : null;
}

/** What a link to a finding's place says. */
export function athenaLabelFor(action: Action): string {
  if (action.command === "table_info") return `Open ${String(action.args?.[0] ?? "the table")}`;
  if (action.command === "query") return "Open the query";
  return `Open ${athenaTabOf(TAB_OF_COMMAND[action.command ?? ""] ?? OVERVIEW_TAB).label}`;
}

/** What a tab's label counts, and whether that's a problem; null for none. */
export function tabCount(page: AthenaPage, key: string): { count: number; isBad: boolean } | null {
  const { totals } = page;
  if (key === QUERIES_TAB && totals.queries !== null) return { count: totals.queries, isBad: false };
  if (key === FAILURES_TAB && totals.failed) return { count: totals.failed, isBad: true };
  if (key === TABLES_TAB && totals.tables !== null) return { count: totals.tables, isBad: false };
  if (key === CRAWLERS_TAB && totals.stuck_crawlers) return { count: totals.stuck_crawlers, isBad: true };
  return null;
}

const STATE_WORDS: Record<string, { label: string; tone: string }> = {
  SUCCEEDED: { label: "Done", tone: "ok" },
  FAILED: { label: "Failed", tone: "bad" },
  CANCELLED: { label: "Cancelled", tone: "warn" },
  RUNNING: { label: "Running", tone: "live" },
  QUEUED: { label: "Queued", tone: "live" },
};

/** How a query ended, in a word, and its tone. */
export function stateWords(state: string): { label: string; tone: string } {
  return STATE_WORDS[state] ?? { label: state || "—", tone: "" };
}

/** What the Queries tab keeps: a status chip, a workgroup, a database, a kind of query and the words typed. */
export interface QueryFilter {
  status: string;
  workgroup: string;
  database: string;
  kind: string;
  text: string;
}

export const QUERY_CHIPS: { key: string; label: string }[] = [
  { key: "", label: "All" },
  { key: "failed", label: "Failed" },
  { key: "costly", label: "Costliest" },
  { key: "cancelled", label: "Cancelled" },
  { key: "running", label: "Running" },
  { key: "reused", label: "Reused a result" },
];

/** A query cheaper than this isn't among the costliest. */
const COSTLY = 0.1;

const MATCHES_CHIP: Record<string, (query: ListedQuery) => boolean> = {
  failed: (query) => query.failure !== "",
  succeeded: (query) => query.state === "SUCCEEDED",
  cancelled: (query) => query.state === "CANCELLED",
  running: (query) => query.state === "RUNNING" || query.state === "QUEUED",
  costly: (query) => query.cost >= COSTLY,
  reused: (query) => query.reused,
};

/** The filter an address asks for (the notebook's match= as the words). */
export function queryFilterOf(args: Record<string, string>): QueryFilter {
  return {
    status: (args.status ?? "").toLowerCase(),
    workgroup: args.workgroup ?? "",
    database: args.database ?? "",
    kind: args.kind ?? "",
    text: args.q ?? args.match ?? "",
  };
}

function holdsWords(query: ListedQuery, words: string[]): boolean {
  const text = [query.sql, query.id, query.workgroup, query.database, query.failure, query.error, ...query.tables]
    .join(" ")
    .toLowerCase();
  return words.every((word) => text.includes(word));
}

/** The queries a filter keeps, newest first, or the dearest first for the costliest. */
export function filterQueries(queries: ListedQuery[], filter: QueryFilter): ListedQuery[] {
  const words = filter.text.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = MATCHES_CHIP[filter.status] ?? (() => true);
  const kept = queries.filter(
    (query) =>
      matches(query) &&
      (!filter.workgroup || query.workgroup === filter.workgroup) &&
      (!filter.database || query.database === filter.database) &&
      (!filter.kind || String(query.kind) === filter.kind) &&
      holdsWords(query, words),
  );
  return filter.status === "costly" ? kept.sort((one, other) => other.cost - one.cost) : kept;
}

/** How many queries each chip keeps. */
export function chipCounts(queries: ListedQuery[]): Record<string, number> {
  const counts: Record<string, number> = { "": queries.length };
  for (const [key, matches] of Object.entries(MATCHES_CHIP)) counts[key] = queries.filter(matches).length;
  return counts;
}

/** The values a field takes, the commonest first, for a menu. */
export function valuesOf(names: string[]): { value: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const name of names) if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts]
    .map(([value, count]) => ({ value, count }))
    .sort((one, other) => other.count - one.count || one.value.localeCompare(other.value));
}

export const TABLE_CHIPS: { key: string; label: string }[] = [
  { key: "", label: "All tables" },
  { key: "bad", label: "Answer nothing" },
  { key: "warn", label: "Read in full" },
  { key: "unread", label: "No query read them" },
  { key: "view", label: "Views" },
];

const MATCHES_TABLE: Record<string, (table: ListedTable) => boolean> = {
  bad: (table) => table.tone === "bad",
  warn: (table) => table.tone === "warn",
  unread: (table) => table.queries === 0,
  view: (table) => table.is_view,
};

/** The tables a chip, a database and the words typed keep, in the page's order (problems first). */
export function filterTables(tables: ListedTable[], chip: string, database: string, text: string): ListedTable[] {
  const words = typedWords(text);
  const matches = MATCHES_TABLE[chip] ?? (() => true);
  return tables.filter((table) => {
    const searched = [table.name, table.format, table.location, table.status, ...table.keys].join(" ").toLowerCase();
    return (
      matches(table) && (!database || table.database === database) && words.every((word) => searched.includes(word))
    );
  });
}

/** How many tables each chip keeps. */
export function tableCounts(tables: ListedTable[]): Record<string, number> {
  const counts: Record<string, number> = { "": tables.length };
  for (const [key, matches] of Object.entries(MATCHES_TABLE)) counts[key] = tables.filter(matches).length;
  return counts;
}

/** The queries a cause stopped, newest first. */
export function queriesOfCause(page: Pick<AthenaPage, "queries">, cause: FailureCause): ListedQuery[] {
  const wanted = new Set(cause.queries);
  return page.queries.filter((query) => wanted.has(query.id));
}

/** Whether something happened in the day before the page was read. */
export function isRecent(iso: string | null | undefined, readAt: string): boolean {
  return Boolean(iso) && Date.parse(readAt) - Date.parse(iso as string) < DAY_MS;
}

/** Where a moment falls in the days a chart draws, 0 to 1, each day the same width. */
export function placeInDays(days: { day: string }[], iso: string): number {
  const first = Date.parse(`${days[0]?.day ?? ""}T00:00:00Z`);
  const share = (Date.parse(iso) - first) / (days.length * DAY_MS);
  return Number.isNaN(share) ? 0 : Math.min(1, Math.max(0, share));
}

/** The kind of query an address names (kind=), the costliest when it names none. */
export function pickedKind(kinds: QueryKind[], kind: string | undefined): number {
  const index = Number(kind || 0);
  return kinds[index] ? index : 0;
}

/** The cause an address names (cause=), the most common when it names none. */
export function pickedCause(causes: FailureCause[], kind: string | undefined): FailureCause | undefined {
  return causes.find((cause) => cause.kind === kind) ?? causes[0];
}

const LINK_LABELS: Record<string, string> = {
  [FAILURES_TAB]: "See why they failed",
  [TABLES_TAB]: "Open the tables",
  [COSTS_TAB]: "See what costs most",
  [CRAWLERS_TAB]: "Open the crawlers",
};

/** The Overview verdict's buttons: the tab it's about first, then what costs most. */
export function verdictLinks(page: AthenaPage, window: Record<string, string>) {
  const { tab } = page.verdict;
  const tabs = [tab, COSTS_TAB].filter((key, index, all) => LINK_LABELS[key] && all.indexOf(key) === index);
  return tabs
    .filter((key) => key === tab || page.totals.cost)
    .map((key, index) => ({
      label: LINK_LABELS[key] ?? "",
      href: athenaPage(key, window),
      isPrimary: index === 0 && key === tab,
    }));
}
