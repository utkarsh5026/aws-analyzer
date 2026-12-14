/**
 * What an API Gateway API's page's other tabs work out in the page, pure: where each tab is read from and opened at,
 * the window it reads, where a time falls on a chart (by the clock, or on a log scale of milliseconds), the calls a
 * filter keeps and the bars they make, the routes as a tree of paths, and where the Lambda run behind a call opens.
 */

import type { ListedCall, RouteCard } from "../api/apiTabs";
import { API_KIND, APIGATEWAY } from "./apiPage";
import { pageRoute } from "./route";
import { type TimeWindow, windowArgs, windowFromArgs } from "./timeWindow";

export const DEFAULT_SINCE = "24h";
const HUNDRED = 100;
const TEN = 10;
const CALL_BINS = 48;

/** The window a tab's address asks for (since=, until=), the last 24 hours when none. */
export function tabWindow(args: Record<string, string>, now: Date): TimeWindow {
  return windowFromArgs(args, now, DEFAULT_SINCE, { allowDays: false });
}

/** Where a tab of an API's page is read from: its stage and window as the server takes them. */
export function apiTabAddress(tab: string, name: string, stage: string, read: Record<string, string>): string {
  const query = new URLSearchParams({ stage, ...read });
  return `api/${APIGATEWAY}/api-tabs/${tab}/${encodeURIComponent(name)}?${query.toString()}`;
}

/** An API's page on a tab and stage, with the window `window` (or the address's other options) in its address. */
export function apiTabPage(name: string, tab: string, stage: string, extra: Record<string, string> = {}): string {
  return pageRoute(APIGATEWAY, API_KIND, name, { tab, stage, ...extra });
}

/** The address options for a picked window, as the page keeps them. */
export function windowOptions(window: TimeWindow): Record<string, string> {
  const { since, until } = windowArgs(window);
  return { since: since ?? "", until: until ?? "" };
}

/** Where the Lambda run behind a call opens: its function's Logs tab with the run's request ID. */
export function lambdaRunRoute(name: string, request: string): string {
  return pageRoute("lambda_functions", "function", name, { tab: "logs", request });
}

/** Where a moment falls between `since` and `until`, 0 to 1 (clamped). */
export function timeShare(iso: string, since: string, until: string): number {
  const start = Date.parse(since);
  const span = Date.parse(until) - start;
  if (!(span > 0)) return 0;
  return Math.min(1, Math.max(0, (Date.parse(iso) - start) / span));
}

/** A clock time the reader's way: '16:45'. */
export function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

/** A few moments along the window to label the time axis with, as shares from 0 to 1 with their clock time. */
export function timeTicks(since: string, until: string, count = 4): { share: number; label: string }[] {
  const start = Date.parse(since);
  const end = Date.parse(until);
  return Array.from({ length: count + 1 }, (_, index) => {
    const share = index / count;
    const label = index === count ? "now" : clock(new Date(start + share * (end - start)).toISOString());
    return { share, label };
  });
}

/** The powers of ten a log scale of milliseconds spans, from below `low` to above `high`. */
export function logBounds(low: number, high: number): [number, number] {
  const bottom = TEN ** Math.floor(Math.log10(Math.max(1, low)));
  const top = TEN ** Math.ceil(Math.log10(Math.max(bottom * TEN, high)));
  return [bottom, top];
}

/** Where `ms` falls on a log scale from `low` to `high`, 0 to 1 (clamped). */
export function logShare(ms: number, low: number, high: number): number {
  const at = Math.log10(Math.max(low, ms));
  return Math.min(1, Math.max(0, (at - Math.log10(low)) / (Math.log10(high) - Math.log10(low))));
}

/** The ticks of a log scale: each power of ten from `low` to `high`. */
export function logTicks(low: number, high: number): number[] {
  const ticks: number[] = [];
  for (let tick = low; tick <= high; tick *= TEN) ticks.push(tick);
  return ticks;
}

/** A status's family: '5xx', '4xx', '2xx' (and 3xx), or '' when the log didn't record one. */
export function statusFamily(status: number | null): string {
  if (status === null) return "";
  if (status >= 500) return "5xx";
  if (status >= 400) return "4xx";
  return "2xx";
}

/** What the Calls tab's chips, menus and search box keep. */
export interface CallFilter {
  /** 'all', 'failed', '5xx', '4xx', '2xx' or 'limit' (ran into the time limit). */
  status: string;
  route: string;
  user: string;
  text: string;
}

export const ALL_CALLS: CallFilter = { status: "all", route: "", user: "", text: "" };

function hasStatus(call: ListedCall, status: string): boolean {
  if (status === "all") return true;
  if (status === "failed") return (call.status ?? 0) >= 400;
  if (status === "limit") return call.at_limit;
  return statusFamily(call.status) === status;
}

function hasText(call: ListedCall, text: string): boolean {
  if (!text) return true;
  const words = [call.request_id, call.lambda_request, call.route, call.path, call.ip, call.user, call.why];
  const wanted = text.toLowerCase();
  return words.some((word) => word.toLowerCase().includes(wanted)) || String(call.status ?? "") === wanted;
}

/** The calls a filter keeps, in the order given. */
export function filterCalls(calls: ListedCall[], filter: CallFilter): ListedCall[] {
  const text = filter.text.trim();
  return calls.filter(
    (call) =>
      hasStatus(call, filter.status) &&
      (!filter.route || call.route === filter.route) &&
      (!filter.user || call.user === filter.user) &&
      hasText(call, text),
  );
}

/** How many calls each status chip would keep. */
export function statusCounts(calls: ListedCall[]): Record<string, number> {
  const counts: Record<string, number> = { all: calls.length, failed: 0, "5xx": 0, "4xx": 0, "2xx": 0, limit: 0 };
  for (const call of calls) {
    for (const key of ["failed", "5xx", "4xx", "2xx", "limit"]) {
      if (hasStatus(call, key)) counts[key] = (counts[key] ?? 0) + 1;
    }
  }
  return counts;
}

/** The distinct values of one of the calls' fields, the most common first, for a menu. */
export function commonValues(calls: ListedCall[], field: "route" | "user"): { value: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const call of calls) {
    const value = call[field];
    if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count);
}

/** One bar of the Calls chart: when it starts, and the answered, refused and failed calls in it. */
export interface CallBin {
  start: number;
  answered: number;
  refused: number;
  failed: number;
}

/** The calls in `count` bars across the window, each split by how they ended. */
export function callBins(calls: ListedCall[], since: string, until: string, count = CALL_BINS): CallBin[] {
  const start = Date.parse(since);
  const step = (Date.parse(until) - start) / count;
  const bins: CallBin[] = Array.from({ length: count }, (_, index) => ({
    start: start + index * step,
    answered: 0,
    refused: 0,
    failed: 0,
  }));
  for (const call of calls) {
    const index = Math.min(count - 1, Math.floor((Date.parse(call.time) - start) / step));
    const bin = bins[index];
    if (!bin) continue;
    const family = statusFamily(call.status);
    if (family === "5xx") bin.failed += 1;
    else if (family === "4xx") bin.refused += 1;
    else bin.answered += 1;
  }
  return bins;
}

/** A share as a whole percentage: '63%'. */
export function wholePercent(share: number): string {
  return `${Math.round(share * HUNDRED)}%`;
}

/** One line of the routes' tree: a folder (a path other routes go on from) or a route, and how deep it sits. */
export type TreeLine =
  | { kind: "folder"; path: string; depth: number }
  | { kind: "route"; card: RouteCard; depth: number };

function segments(path: string): string[] {
  return path.split("/").filter(Boolean);
}

/**
 * The routes as a tree of their paths: each path once, a folder line for a path that only leads on, its routes under
 * it (GET before POST), the paths in order. A WebSocket route key ('$connect') is a route at the top.
 */
export function routeTree(cards: RouteCard[]): TreeLine[] {
  const byPath = new Map<string, RouteCard[]>();
  for (const card of cards) {
    const path = card.line.path || card.line.key;
    byPath.set(path, [...(byPath.get(path) ?? []), card]);
  }
  const paths = [...byPath.keys()].sort((a, b) => a.localeCompare(b));
  const lines: TreeLine[] = [];
  const shown = new Set<string>();
  for (const path of paths) {
    const parts = segments(path);
    for (let depth = 1; depth < parts.length; depth += 1) {
      const folder = `/${parts.slice(0, depth).join("/")}`;
      if (!shown.has(folder) && !byPath.has(folder)) lines.push({ kind: "folder", path: folder, depth: depth - 1 });
      shown.add(folder);
    }
    shown.add(path);
    const depth = Math.max(0, parts.length - 1);
    const routes = [...(byPath.get(path) ?? [])].sort((a, b) => a.line.method.localeCompare(b.line.method));
    for (const card of routes) lines.push({ kind: "route", card, depth });
  }
  return lines;
}

/** The last part of a path as the tree shows it under its folder: '/orders/{id}' -> '/{id}'. */
export function lastPart(path: string): string {
  const parts = segments(path);
  return parts.length ? `/${parts[parts.length - 1]}` : path;
}
