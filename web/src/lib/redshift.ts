/**
 * A Redshift warehouse's own page (`#/redshift/@warehouse/cluster/orders-dw`, or `serverless/analytics`): its tabs, its
 * addresses, the verdict's buttons, and the arithmetic of its chart. The region's list is redshiftList.ts.
 */

import type { HourUse, UsageLimit, WarehousePage } from "../api/redshift";
import { askedDays, type DayWindow, dayArgs, dayLimits, dayQuery } from "./dayWindow";
import { pageRoute } from "./route";

export const REDSHIFT = "redshift";
export const WAREHOUSE_KIND = "warehouse";
/** The list's address: #/redshift/warehouses. */
export const WAREHOUSE_LIST_PAGE = "warehouses";
export const OVERVIEW_TAB = "overview";
export const QUERIES_TAB = "queries";
export const EVENTS_TAB = "events";
export const SETTINGS_TAB = "settings";
export const DEFAULT_DAYS = 7;
export const MOST_DAYS = 14;
const USUAL: DayWindow = { days: DEFAULT_DAYS };
/** The days its pages can read. */
export const DAY_LIMITS = dayLimits("rolling", DEFAULT_DAYS, MOST_DAYS);
const SERVERLESS = "serverless";
const GB_PER_TB = 1024;
const PERCENT = 100;

export interface WarehouseTab {
  key: string;
  label: string;
  /** What the tab answers, in one sentence: its hover card's first line. */
  about: string;
  shows: string[];
  reads: string;
}

export const WAREHOUSE_TABS: WarehouseTab[] = [
  {
    key: OVERVIEW_TAB,
    label: "Overview",
    about: "Is it up, is it worth what it costs, and what should I fix first?",
    shows: ["How busy it was, hour by hour", "The hours nobody was connected", "Cost a month"],
    reads: "Redshift's settings and its CloudWatch numbers",
  },
  {
    key: QUERIES_TAB,
    label: "Queries",
    about: "Are queries slow because they wait, or because of what they do?",
    shows: ["Where queries' time went", "What Redshift's Advisor suggests", "SQL to copy that names the slow ones"],
    reads: "CloudWatch and Redshift's Advisor. It never runs a query",
  },
  {
    key: EVENTS_TAB,
    label: "Events",
    about: "What happened to it lately?",
    shows: ["Restarts, resizes, failed health checks and snapshots, newest first"],
    reads: "Redshift, which keeps 14 days, for clusters only",
  },
  {
    key: SETTINGS_TAB,
    label: "Settings",
    about: "How is it set up, and how do I connect to it?",
    shows: ["Its endpoint and database", "Snapshots, encryption and audit log", "Network and roles"],
    reads: "Redshift's settings",
  },
];

/** Whether a warehouse named 'serverless/analytics' is a Serverless workgroup. */
export function isServerless(ref: string): boolean {
  return ref.startsWith(`${SERVERLESS}/`);
}

/** 'cluster/orders-dw' -> 'orders-dw'. */
export function nameOfRef(ref: string): string {
  return ref.split("/").at(-1) ?? ref;
}

/** What a warehouse is, in words. */
export function kindWords(ref: string): string {
  return isServerless(ref) ? "Serverless workgroup" : "Cluster";
}

/** A warehouse's tabs: Redshift keeps no events for a Serverless workgroup. */
export function tabsFor(ref: string): WarehouseTab[] {
  return isServerless(ref) ? WAREHOUSE_TABS.filter((tab) => tab.key !== EVENTS_TAB) : WAREHOUSE_TABS;
}

/** The tab an address names, the Overview when it names none or one there isn't. */
export function warehouseTabOf(args: Record<string, string>): WarehouseTab {
  return WAREHOUSE_TABS.find((tab) => tab.key === args.tab) ?? (WAREHOUSE_TABS[0] as WarehouseTab);
}

/** The days an address asks for: since= and until=, the usual ones when it asks for none. */
export function daysOf(args: Record<string, string>): DayWindow {
  return askedDays(args, DAY_LIMITS);
}

/** A warehouse's page ('cluster/orders-dw'), on a tab (the Overview when ''). */
export function warehousePage(ref: string, tab = "", days: DayWindow = USUAL): string {
  const args: Record<string, string> = {};
  if (tab && tab !== OVERVIEW_TAB) args.tab = tab;
  Object.assign(args, dayArgs(days, DEFAULT_DAYS));
  return pageRoute(REDSHIFT, WAREHOUSE_KIND, ref, args);
}

/** GET /api/redshift/warehouse. */
export function pageAddress(ref: string, days: DayWindow, refresh = false): string {
  const query = new URLSearchParams({ ref, ...dayQuery(days) });
  if (refresh) query.set("refresh", "true");
  return `api/${REDSHIFT}/warehouse?${query.toString()}`;
}

/** The verdict's button: its events when it's down, else where its queries' time goes when they wait or fail. */
export function verdictLinks(page: WarehousePage): { label: string; href: string; isPrimary: boolean }[] {
  const { ref } = page.warehouse;
  if (page.verdict.label === "Down" && !isServerless(ref))
    return [{ label: "Events", href: warehousePage(ref, EVENTS_TAB, page), isPrimary: true }];
  if (!page.stages.length) return [];
  const isAboutQueries = page.verdict.label === "Queries wait";
  return [
    {
      label: isAboutQueries ? "Find the slow ones" : "Queries",
      href: warehousePage(ref, QUERIES_TAB, page),
      isPrimary: isAboutQueries,
    },
  ];
}

/** 0.348 -> '35%'; a share so small it would read as nothing is 'under 1%'. */
export function shareWords(share: number | null): string {
  if (share === null) return "—";
  if (share > 0 && share < 0.01) return "under 1%";
  return `${Math.round(share * PERCENT)}%`;
}

/** 582.4 -> '582 GB', 6717 -> '6.6 TB'. */
export function storedWords(gigabytes: number | null): string {
  if (gigabytes === null) return "—";
  if (gigabytes < GB_PER_TB) return `${Math.round(gigabytes).toLocaleString("en-US")} GB`;
  return `${(gigabytes / GB_PER_TB).toFixed(1)} TB`;
}

/** 1569.8 -> '1,570', 3.42 -> '3.4'. */
export function rpuWords(hours: number): string {
  return hours >= 10 ? Math.round(hours).toLocaleString("en-US") : `${Math.round(hours * 10) / 10}`;
}

/** The largest first, but waiting always leads: it's the one that isn't work. */
export function stagesInOrder(page: Pick<WarehousePage, "stages">): WarehousePage["stages"] {
  const isWaiting = (key: string) => Number(key === "QueryWaiting");
  return [...page.stages].sort((one, other) => isWaiting(other.key) - isWaiting(one.key) || other.share - one.share);
}

/** What a usage limit does, in a sentence: '200 RPU-hours a week, then its queries are turned off'. */
export function limitWords(limit: UsageLimit): string {
  const period = { daily: "day", weekly: "week", monthly: "month" }[limit.period] ?? limit.period;
  const then = {
    deactivate: "its queries are turned off",
    "emit-metric": "CloudWatch gets a metric to alarm on",
    log: "a line is written in a system table",
  }[limit.breach_action];
  return `${limit.amount.toLocaleString("en-US")} RPU-hours a ${period}${then ? `, then ${then}` : ""}`;
}

/** Whether anyone was connected in an hour; null when CloudWatch doesn't say. */
export function wasUsed(hour: HourUse): boolean | null {
  return hour.connections === null ? null : hour.connections > 0;
}

export interface Stretch {
  from: number;
  to: number;
}

/** The runs of hours nobody was connected, each from its first hour to just after its last. */
export function idleStretches(hours: HourUse[]): Stretch[] {
  const stretches: Stretch[] = [];
  hours.forEach((hour, index) => {
    if (wasUsed(hour) !== false) return;
    const last = stretches.at(-1);
    if (last?.to === index) last.to = index + 1;
    else stretches.push({ from: index, to: index + 1 });
  });
  return stretches;
}

/** A line through one number of each hour, broken where an hour has none. x and y are where a place and a value go. */
export function hourPath(
  hours: HourUse[],
  key: "cpu" | "disk",
  x: (index: number) => number,
  y: (value: number) => number,
): string {
  let path = "";
  let isDrawing = false;
  hours.forEach((hour, index) => {
    const value = hour[key];
    if (value !== null) path += `${isDrawing ? "L" : "M"}${x(index).toFixed(1)},${y(value).toFixed(1)}`;
    isDrawing = value !== null;
  });
  return path;
}

const NICE_STEPS = [1, 2, 3, 4, 6, 8, 10];

/** The top of an axis for RPU-hours: a round number over the highest that quarters evenly. */
export function rpuTop(hours: HourUse[]): number {
  const highest = Math.max(0, ...hours.map((hour) => hour.rpu_hours ?? 0));
  if (!highest) return 1;
  const power = 10 ** Math.floor(Math.log10(highest));
  return (NICE_STEPS.find((step) => step * power >= highest) ?? 10) * power;
}
