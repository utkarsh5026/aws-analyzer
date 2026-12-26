/**
 * What an API's Why, Test, Check-up and What changed tabs work out in the page, pure: where each is read from, where a
 * call stopped among the gates and how Nim feels there, what a pasted token says of itself (read here, sent nowhere),
 * what a test still needs before it can be sent, the cell of the check-up to open first, and the days' chart.
 */

import type { ChangeEvent, CheckedRoute, ErrorDay, GateStep, RouteCheck, TestRoute } from "../api/apiChecks";
import type { LastChange } from "../api/function";
import { APIGATEWAY, MOST_DAYS } from "./apiPage";
import type { Mood } from "./nim";
import type { ChartDay } from "./overview";
import { relativeMinutes, type TimeWindow } from "./timeWindow";

const MINUTE_MS = 60_000;
const HOUR_MINUTES = 60;
const DAY_MINUTES = 1440;
const CELL_MARK = "|";

/** Where a tab is read from: its options left out when they're empty. */
export function checksAddress(tab: string, name: string, options: Record<string, string> = {}): string {
  const filled = Object.entries(options).filter(([, value]) => value !== "");
  const query = new URLSearchParams(filled).toString();
  return `api/${APIGATEWAY}/api-checks/${tab}/${encodeURIComponent(name)}${query ? `?${query}` : ""}`;
}

/** The place in `steps` where a call stopped: the last gate it reached, or the first that failed it, else its answer. */
export function stopIndex(steps: GateStep[]): number {
  const unreached = steps.findIndex((step) => step.state === "skip");
  if (unreached > 0) return unreached - 1;
  const failed = steps.findIndex((step) => step.state === "bad");
  return failed >= 0 ? failed : steps.length - 1;
}

/** The gate to explain first: where most calls stop, else the first that's in question, else the first. */
export function tellingGate(steps: GateStep[]): string {
  const busiest = [...steps].sort((a, b) => b.stopped - a.stopped)[0];
  if (busiest?.stopped) return busiest.key;
  const asked = steps.find((step) => step.state === "bad") ?? steps.find((step) => step.state === "warn");
  return (asked ?? steps[0])?.key ?? "";
}

/** How Nim feels at a gate a call stopped at, or got through. */
export function moodAtGate(state: string): Mood {
  if (state === "bad") return "flopped";
  if (state === "warn" || state === "unknown") return "worried";
  return "cheering";
}

/** What a token says of itself: nothing about whether its signature is good, which only the API can tell. */
export interface TokenWords {
  words: string;
  tone: "ok" | "warn" | "";
}

function claimsOf(token: string): Record<string, unknown> | null {
  const middle = token.replace(/^bearer\s+/i, "").split(".")[1];
  if (!middle) return null;
  try {
    const claims: unknown = JSON.parse(atob(middle.replace(/-/g, "+").replace(/_/g, "/")));
    return claims && typeof claims === "object" ? (claims as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function spanWords(minutes: number): string {
  if (minutes < 1) return "less than a minute";
  if (minutes < HOUR_MINUTES) return `${Math.floor(minutes)} min`;
  if (minutes < DAY_MINUTES) return `${Math.floor(minutes / HOUR_MINUTES)} h`;
  return `${Math.floor(minutes / DAY_MINUTES)} d`;
}

/** What Nim says of a token as it's pasted: expired, how long it has left, or that it isn't a JWT; '' for none. */
export function tokenWords(token: string, now: number): TokenWords {
  if (!token.trim()) return { words: "", tone: "" };
  const claims = claimsOf(token.trim());
  if (!claims) return { words: "This isn't a JWT, so I can't tell whether it has expired.", tone: "" };
  if (typeof claims.exp !== "number") return { words: "This token has no expiry in it.", tone: "" };
  const minutes = (claims.exp * 1000 - now) / MINUTE_MS;
  if (minutes <= 0) return { words: `This token expired ${spanWords(-minutes)} ago. Get a fresh one.`, tone: "warn" };
  return { words: `This token is good for another ${spanWords(minutes)}.`, tone: "ok" };
}

/** What a test is filled in with. The token and key live in the page's memory only. */
export interface TestDraft {
  params: Record<string, string>;
  query: string;
  token: string;
  apiKey: string;
  origin: string;
  times: number;
}

export const EMPTY_DRAFT: TestDraft = { params: {}, query: "", token: "", apiKey: "", origin: "", times: 1 };

/** What's still missing before `route` can be sent, in words; '' when it can go. */
export function missingWords(route: TestRoute, draft: TestDraft): string {
  const empty = route.params.filter((name) => !draft.params[name]?.trim());
  if (!empty.length) return "";
  return `Fill in ${empty.map((name) => `{${name}}`).join(" and ")} first.`;
}

/** The address a draft calls, as it's typed: '/orders/{id}' with A-1 -> '.../orders/A-1?limit=10'. */
export function draftUrl(route: TestRoute, draft: TestDraft): string {
  const filled = route.params.reduce((url, name) => {
    const value = draft.params[name]?.trim();
    if (!value) return url;
    const isRest = url.includes(`{${name}+}`);
    const written = isRest ? value.split("/").map(encodeURIComponent).join("/") : encodeURIComponent(value);
    return url.replace(isRest ? `{${name}+}` : `{${name}}`, () => written);
  }, route.url);
  const query = draft.query.trim().replace(/^\?/, "");
  return query ? `${filled}?${query}` : filled;
}

/** The route the Test tab opens on: the one asked for, else the first that's sent with nothing to fill in. */
export function openedRoute(routes: TestRoute[], asked: string): TestRoute | null {
  return (
    routes.find((route) => route.key === asked) ??
    routes.find((route) => route.sends && !route.params.length) ??
    routes[0] ??
    null
  );
}

/** A cell of the check-up as the address keeps it: 'GET /orders|stage'. */
export function cellArg(route: string, column: string): string {
  return `${route}${CELL_MARK}${column}`;
}

const WORST = ["bad", "warn", "unknown", "ok"];

/** The cell an address names, else the worst one, the first of its kind; null when nothing was checked. */
export function openedCell(routes: CheckedRoute[], asked: string): { route: string; column: string } | null {
  const cells = routes.flatMap((route) => route.checks.map((check) => ({ route: route.route, check })));
  const named = cells.find((cell) => cellArg(cell.route, cell.check.column) === asked);
  const worst = WORST.map((state) => cells.find((cell) => cell.check.state === state)).find(Boolean);
  const found = named ?? worst ?? cells[0];
  return found ? { route: found.route, column: found.check.column } : null;
}

function flagOf(event: ChangeEvent): string {
  return event.function ? `${event.function} changed` : "deployed";
}

/** What the safe calls add to the check-up's verdict: how many answered as they should, and which didn't. */
export function calledWords(tests: Map<string, RouteCheck>): string {
  if (!tests.size) return "";
  const wrong = [...tests].filter(([, check]) => check.state !== "ok").map(([route]) => route);
  const count = tests.size === 1 ? "1 route" : `${tests.size} routes`;
  if (!wrong.length) return `I just called ${count}, and every answer was as it should be.`;
  return `I just called ${count}: ${wrong.join(", ")} didn't answer as it should.`;
}

/** The days as the rate chart draws them, what changed flagged on its day. */
export function changeDays(daily: ErrorDay[], events: ChangeEvent[]): ChartDay[] {
  return daily.map((day) => {
    const onDay = events.filter((event) => event.when.slice(0, 10) === day.day.slice(0, 10));
    return {
      day: day.day.slice(0, 10),
      calls: day.calls,
      failed: day.errors,
      deploys: [...new Set(onDay.map(flagOf))],
    };
  });
}

function rateOf(days: ErrorDay[]): number {
  const calls = days.reduce((sum, day) => sum + day.calls, 0);
  return calls ? days.reduce((sum, day) => sum + day.errors, 0) / calls : 0;
}

/** The jump to shade the chart from, the day errors began; null when they didn't jump. */
export function errorJump(daily: ErrorDay[], began: string | null): LastChange | null {
  if (!began) return null;
  const split = daily.findIndex((day) => day.day.slice(0, 10) === began.slice(0, 10));
  if (split <= 0) return null;
  return {
    changed: began,
    rate_before: rateOf(daily.slice(0, split)),
    rate_after: rateOf(daily.slice(split)),
    days_before: split,
    worse: true,
  };
}

/** The whole days from a picked window's start to now, 1 to MOST_DAYS. */
export function daysBack(window: TimeWindow, now: Date): number {
  if (window.kind === "days") return MOST_DAYS;
  const minutes =
    window.kind === "recent" ? relativeMinutes(window.since) : (now.getTime() - Date.parse(window.from)) / MINUTE_MS;
  const days = Math.ceil(minutes / DAY_MINUTES);
  return Math.min(MOST_DAYS, Math.max(1, days));
}

/** A body to show as a tree, or null when it isn't a JSON object or list. */
export function jsonBody(body: string): object | null {
  try {
    const value: unknown = JSON.parse(body);
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}
