/**
 * An RDS or Aurora database's own page (`#/rds/@database/instance/orders-db`, or `cluster/checkout`): its tabs, its
 * addresses, the verdict's buttons, and the arithmetic of its chart. The region's list is rdsList.ts.
 */

import type {
  DatabaseEvent,
  DatabasePage,
  HourUse,
  Limit,
  LimitKey,
  LoadHistory,
  LoadPage,
  PageMember,
  PageQuery,
  Support,
} from "../api/rds";
import { askedDays, type DayWindow, dayArgs, dayLimits, dayQuery, dayWindowOf, pickedWindow } from "./dayWindow";
import { pageRoute } from "./route";
import { readArgs, type TimeWindow, windowDays, windowFromArgs } from "./timeWindow";

export const RDS = "rds";
export const DATABASE_KIND = "database";
/** The list's address: #/rds/databases. */
export const DATABASE_LIST_PAGE = "databases";
export const OVERVIEW_TAB = "overview";
export const QUERIES_TAB = "queries";
export const EVENTS_TAB = "events";
export const SETTINGS_TAB = "settings";
export const DEFAULT_DAYS = 7;
/** The days its Overview can read. */
export const DAY_LIMITS = dayLimits("rolling", DEFAULT_DAYS, 14);
const LOAD_SINCE = "24h";
const LOAD_MOST_DAYS = 7;
/** What the Queries tab can read. */
export const LOAD_LIMITS = dayLimits("moments", 1, LOAD_MOST_DAYS);
const BYTES_PER_GB = 1024 ** 3;
const FULL_PERCENT = 100;

export interface DatabaseTab {
  key: string;
  label: string;
  /** What the tab answers, in one sentence: its hover card's first line. */
  about: string;
  shows: string[];
  reads: string;
}

export const DATABASE_TABS: DatabaseTab[] = [
  {
    key: OVERVIEW_TAB,
    label: "Overview",
    about: "Is it full, slow or out of connections, and what should I fix first?",
    shows: ["What it could run out of", "Each of them hour by hour", "Cost a month"],
    reads: "RDS's settings and its CloudWatch numbers",
  },
  {
    key: QUERIES_TAB,
    label: "Queries",
    about: "Which statements keep it busy, and what do they wait for?",
    shows: ["The heaviest statements, their values taken out", "SQL to copy for what only the database knows"],
    reads: "Performance Insights, when it's on. It never runs a query",
  },
  {
    key: EVENTS_TAB,
    label: "Events",
    about: "What happened to it lately?",
    shows: ["Failovers, restarts, backups and warnings, newest first"],
    reads: "RDS, which keeps 14 days",
  },
  {
    key: SETTINGS_TAB,
    label: "Settings",
    about: "How is it set up, and how do I connect to it?",
    shows: ["Its address", "Backups, encryption and logs", "Network and roles"],
    reads: "RDS's settings",
  },
];

/** The tab an address names, the Overview when it names none or one there isn't. */
export function databaseTabOf(args: Record<string, string>): DatabaseTab {
  return DATABASE_TABS.find((tab) => tab.key === args.tab) ?? (DATABASE_TABS[0] as DatabaseTab);
}

/** A database's page ('instance/orders-db'), on a tab (the Overview when ''), with what else its address says. */
export function databasePage(ref: string, tab = "", more: Record<string, string> = {}): string {
  const args = tab && tab !== OVERVIEW_TAB ? { tab, ...more } : more;
  return pageRoute(RDS, DATABASE_KIND, ref, args);
}

/** The days an address asks for: since= and until=, the usual ones when it asks for none. */
export function daysOf(args: Record<string, string>): DayWindow {
  return askedDays(args, DAY_LIMITS);
}

/** GET /api/rds/database. */
export function pageAddress(ref: string, days: DayWindow, refresh = false): string {
  const query = new URLSearchParams({ ref, ...dayQuery(days) });
  if (refresh) query.set("refresh", "true");
  return `api/${RDS}/database?${query.toString()}`;
}

/** The time the Queries tab reads: the address's when it's short enough, else its newest days, a day when none. */
export function loadWindowOf(args: Record<string, string>, now: Date): TimeWindow {
  const window = windowFromArgs(args, now, LOAD_SINCE, { allowDays: false });
  if (windowDays(window) <= LOAD_LIMITS.mostDays) return window;
  return pickedWindow(dayWindowOf(window, LOAD_LIMITS));
}

/** GET /api/rds/load: the statements that kept `member` busy, over the last day when no `window` is given. */
export function loadAddress(ref: string, member: string, window?: TimeWindow, now = new Date()): string {
  const query = new URLSearchParams({ ref, member, ...(window ? readArgs(window, now) : {}) });
  return `api/${RDS}/load?${query.toString()}`;
}

const ABOUT_QUERIES = ["CPU busy", "Short of memory", "Disk at its limit", "Few connections left", "At its most"];

/** The verdict's button: its events when it's down, else its queries, first when they're likely why. */
export function verdictLinks(page: DatabasePage): { label: string; href: string; isPrimary: boolean }[] {
  const { ref, is_stopped: isStopped } = page.database;
  const { label } = page.verdict;
  const kept = dayArgs(page, DEFAULT_DAYS);
  if (label === "Down" || label === "Full")
    return [{ label: "Events", href: databasePage(ref, EVENTS_TAB, kept), isPrimary: true }];
  if (isStopped || !page.members.length) return [];
  const isPrimary = ABOUT_QUERIES.includes(label);
  return [
    { label: isPrimary ? "Find what uses it" : "Queries", href: databasePage(ref, QUERIES_TAB, kept), isPrimary },
  ];
}

/** The limit the chart draws: the one the address names, else the first that's off, else the most used. */
export function limitShown(limits: Limit[], asked: string): Limit | undefined {
  const named = limits.find((limit) => limit.key === asked);
  const strained = limits.find((limit) => limit.tone === "bad") ?? limits.find((limit) => limit.tone === "warn");
  return named ?? strained ?? [...limits].sort((one, other) => other.share - one.share)[0];
}

/** How much of a limit an instance used in an hour, in the unit of its ceiling; null when CloudWatch doesn't say. */
export function usedIn(hour: HourUse, key: LimitKey, page: DatabasePage, member: PageMember): number | null {
  if (key === "cpu") return hour.cpu;
  if (key === "connections") return hour.connections;
  if (key === "capacity") return hour.acus;
  if (key === "speed") return hour.reads === null || hour.writes === null ? null : hour.reads + hour.writes;
  const [free, whole] =
    key === "memory" ? [hour.memory_free, member.memory_gb] : [hour.disk_free, page.database.storage.size_gb];
  return free === null || !whole ? null : Math.max(whole - free / BYTES_PER_GB, 0);
}

/** The most an instance may use of a limit; null when that isn't known. */
export function ceilingOf(key: LimitKey, page: DatabasePage, member: PageMember): number | null {
  const ceilings: Record<LimitKey, number | null> = {
    cpu: FULL_PERCENT,
    connections: member.most_connections,
    capacity: page.database.most_acus,
    speed: member.most_iops,
    memory: member.memory_gb,
    storage: page.database.storage.size_gb,
  };
  return ceilings[key];
}

export const UNIT_OF_LIMIT: Record<LimitKey, string> = {
  cpu: "%",
  connections: "",
  capacity: " ACUs",
  speed: "/s",
  memory: " GB",
  storage: " GB",
};

/** 1450.4 -> '1,450', 7.25 -> '7.3', with its limit's unit after it. */
export function amountWords(value: number | null, key: LimitKey): string {
  if (value === null) return "—";
  const rounded = value >= 10 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${rounded.toLocaleString("en-US")}${UNIT_OF_LIMIT[key]}`;
}

export interface Line {
  member: PageMember;
  values: (number | null)[];
}

/** A line per instance that has the limit, its writer first. */
export function linesOf(page: DatabasePage, key: LimitKey): Line[] {
  return page.members
    .filter((member) => member.hours.length > 1 && member.limits.some((limit) => limit.key === key))
    .map((member) => ({ member, values: member.hours.map((hour) => usedIn(hour, key, page, member)) }));
}

const HOURS_PER_DAY = 24;
const LONGEST_FORECAST_DAYS = 14;

/** The limits with the one closest to running out first; what's off always leads. */
export function limitsInOrder(limits: Limit[]): Limit[] {
  const isOff = (limit: Limit) => Number(limit.tone !== "ok");
  return [...limits].sort((one, other) => isOff(other) - isOff(one) || other.share - one.share);
}

/** For how many hours past now a disk that fills is drawn, up to when it's full; 0 for anything else. */
export function forecastHours(limit: Limit): number {
  const { days, tone } = limit;
  return days === null || tone === "ok" || days > LONGEST_FORECAST_DAYS ? 0 : Math.max(days * HOURS_PER_DAY, 1);
}

/** The highest value of the lines and where it is; null with none. */
export function peakOf(lines: Line[]): { index: number; value: number } | null {
  let peak: { index: number; value: number } | null = null;
  for (const line of lines)
    line.values.forEach((value, index) => {
      if (value !== null && value > (peak?.value ?? 0)) peak = { index, value };
    });
  return peak;
}

/** 'Friday, Jan 1': the day `days` after a moment. */
export function dayAfter(iso: string, days: number): string {
  const moment = new Date(new Date(iso).getTime() + days * HOURS_PER_DAY * 3_600_000);
  return moment.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
}

/** What a limit's history says, as its chart's heading. */
export function limitStory(limit: Limit, readAt: string): string {
  if (forecastHours(limit)) return `Full around ${dayAfter(readAt, limit.days ?? 0)} if it keeps growing like this`;
  const worry = limit.tone !== "ok";
  const stories: Record<LimitKey, [string, string]> = {
    storage: ["Its disk is nearly full", "Its disk has room"],
    connections: ["Close to turning connections away", "Plenty of connections left"],
    memory: ["Almost no memory left when it's busy", "It has the memory it needs"],
    capacity: ["It hits its ceiling when it's busy", "It has room to scale up"],
    cpu: ["Its CPU has nothing left when it's busy", "Its CPU keeps up"],
    speed: ["Its disk is as fast as it may go", "Its disk is fast enough"],
  };
  return stories[limit.key][worry ? 0 : 1];
}

/** The events worth a mark that happened within the hours drawn, each with the place of its hour. */
export function eventMarks(events: DatabaseEvent[], hours: HourUse[]): { index: number; event: DatabaseEvent }[] {
  const first = hours[0];
  if (!first) return [];
  const start = new Date(first.time).getTime();
  return events
    .filter((event) => eventTone(event.categories) !== "idle")
    .map((event) => ({ event, index: Math.floor((new Date(event.time).getTime() - start) / 3_600_000) }))
    .filter(({ index }) => index >= 0 && index < hours.length);
}

/** A line through its values, broken where an hour has none. x and y are where a place and a value go. */
export function linePath(
  values: (number | null)[],
  x: (index: number) => number,
  y: (value: number) => number,
): string {
  let path = "";
  let isDrawing = false;
  values.forEach((value, index) => {
    if (value !== null) path += `${isDrawing ? "L" : "M"}${x(index).toFixed(1)},${y(value).toFixed(1)}`;
    isDrawing = value !== null;
  });
  return path;
}

const WAIT_COLOURS: Record<string, string> = {
  "Reading or writing the disk": "var(--accent)",
  "Using the CPU": "color-mix(in srgb, var(--ok) 72%, var(--surface))",
  "Waiting for a lock": "color-mix(in srgb, var(--ink) 58%, var(--surface))",
};

/** A wait's colour, the same wherever it's drawn; the rarer kinds share a quiet one. */
export function waitColour(says: string): string {
  return WAIT_COLOURS[says] ?? "var(--line-2)";
}

export interface LoadBand {
  says: string;
  /** Where the band starts and ends at each time, in sessions, on top of the ones before it. */
  from: number[];
  to: number[];
}

/** The waits stacked on each other, the largest at the bottom. */
export function loadBands(history: LoadHistory): LoadBand[] {
  let under = history.times.map(() => 0);
  return history.waits.map(({ says, values }) => {
    const from = under;
    under = from.map((base, place) => base + (values[place] ?? 0));
    return { says, from, to: under };
  });
}

/** The top of the chart: over the busiest moment and the vCPUs, so the line of what it can run always shows. */
export function loadCeiling(history: LoadHistory, vcpus: number | null): number {
  const ROOM = 1.15;
  return Math.max(history.peak?.load ?? 0, vcpus ?? 0, 0.1) * ROOM;
}

/** The moments worth a label on a chart of `history`: every `every` hours on the reader's clock. */
export function clockTicks(times: string[], every: number): { index: number; label: string }[] {
  return times.flatMap((iso, index) => {
    const moment = new Date(iso);
    const before = index ? new Date(times[index - 1] as string).getHours() : moment.getHours();
    const isNewHour = moment.getHours() !== before && moment.getHours() % every === 0;
    return isNewHour ? [{ index, label: `${String(moment.getHours()).padStart(2, "0")}:00` }] : [];
  });
}

/** 0.93 -> '0.93', 12.4 -> '12.4': sessions at work, which are often less than one. */
export function sessionsWords(load: number): string {
  return load >= 1 ? load.toFixed(1) : load.toFixed(2);
}

/** The waits behind a load, the largest first, each with what it means: the colours of the bars and their key. */
export function waitsOf(load: LoadPage): { says: string; load: number }[] {
  const byMeaning = new Map<string, number>();
  for (const wait of load.queries.flatMap((query) => query.waits))
    byMeaning.set(wait.says, (byMeaning.get(wait.says) ?? 0) + wait.load);
  return [...byMeaning].map(([says, amount]) => ({ says, load: amount })).sort((one, other) => other.load - one.load);
}

/** One statement's waits by what they mean, in the order `waits` lists them, each a share of the instance's load. */
export function waitShares(query: PageQuery, waits: { says: string }[]): { says: string; share: number }[] {
  return waits
    .map(({ says }) => {
      const load = query.waits.filter((wait) => wait.says === says).reduce((sum, wait) => sum + wait.load, 0);
      return { says, share: query.load ? (load / query.load) * query.share : 0 };
    })
    .filter((part) => part.share > 0);
}

/** 41 -> '41 a second', 0.5 -> '30 a minute', 0.02 -> '72 an hour'. */
export function rateWords(perSecond: number | null): string {
  if (perSecond === null) return "—";
  const periods: [number, string][] = [
    [1, "second"],
    [60, "minute"],
    [3600, "hour"],
    [86_400, "day"],
  ];
  const [times, period] = periods.find(([seconds]) => perSecond * seconds >= 1) ?? [86_400, "day"];
  const count = Math.round(perSecond * times);
  return `${count.toLocaleString("en-US")} ${period === "hour" ? "an" : "a"} ${period}`;
}

/** 0.62 -> '0.6 ms', 6100 -> '6.1 s'. */
export function latencyWords(ms: number | null): string {
  if (ms === null) return "—";
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)} s`;
  return `${ms >= 10 ? Math.round(ms) : ms.toFixed(1)} ms`;
}

const TROUBLE = ["failure", "low storage"];
const CHANGE = ["failover", "availability", "maintenance", "recovery", "configuration change"];

/** How much an event matters, by RDS's own category for it. */
export function eventTone(categories: string[]): string {
  if (categories.some((category) => TROUBLE.includes(category))) return "bad";
  return categories.some((category) => CHANGE.includes(category)) ? "warn" : "idle";
}

/** Where its version is in its support: a word, and when that ends. null when nothing says. */
export function supportWords(
  support: Support | null,
  now: Date,
): { label: string; tone: string; until: string } | null {
  if (!support?.standard_ends) return null;
  const isPast = new Date(support.standard_ends) <= now;
  if (!isPast) return { label: "Standard support", tone: "ok", until: support.standard_ends };
  const until = support.extended_ends;
  if (until && new Date(until) > now) return { label: "Extended Support, billed", tone: "bad", until };
  return { label: "Out of support", tone: "bad", until: until ?? support.standard_ends };
}

/** The command that connects to it, in the engine's own client; '' without an address. */
export function connectCommand(database: DatabasePage["database"]): string {
  const { endpoint, port, engine, first_database: name } = database;
  if (!endpoint) return "";
  if (engine.includes("postgres"))
    return `psql "host=${endpoint} port=${port} dbname=${name || "postgres"} user=<user> sslmode=require"`;
  if (engine.includes("mysql") || engine === "mariadb")
    return `mysql -h ${endpoint} -P ${port} -u <user> -p ${name}`.trim();
  return "";
}

/** What it is and runs on, in a line: 'PostgreSQL 16.4 · db.m7g.large · 2 vCPUs, 8 GB · a standby in another zone'. */
export function machineWords({ database, members }: Pick<DatabasePage, "database" | "members">): string {
  const [first] = members;
  const version = database.version.split(".mysql_aurora")[0];
  const machine = first?.vcpus && first.memory_gb ? `${first.vcpus} vCPUs, ${first.memory_gb} GB each` : "";
  const standby = database.is_multi_az && database.kind === "instance" ? "a standby in another zone" : "";
  return [
    `${database.engine_title} ${version}`,
    database.size,
    members.length > 1 ? machine : machine.replace(" each", ""),
    standby,
  ]
    .filter(Boolean)
    .join(" · ");
}
