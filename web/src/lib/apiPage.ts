/**
 * An API Gateway API's own page (`#/apigateway/@api/orders-api`): its tabs (Overview, drawn from the page's data, and
 * the notebook's reports for the rest, each its command run with the page's stage), where a call in a finding goes on
 * it, the verdict's buttons, the map's sides (routes on the left, the backends they call on the right) and the words
 * the page puts on numbers.
 */

import type { ApiPage, Backend, RouteLine } from "../api/apigateway";
import type { Action } from "../blocks/types";
import { pageRoute } from "./route";

export const APIGATEWAY = "apigateway";
export const API_KIND = "api";
export const OVERVIEW_TAB = "overview";
export const DEFAULT_DAYS = 7;
export const MOST_DAYS = 30;

const PERCENT = 100;
const MS_PER_SECOND = 1000;
const SLOW_ROUTE_SHARE = 0.8;

/** One tab of an API's page: its address, what it says, and the command whose report it is ('' for Overview). */
export interface ApiTab {
  key: string;
  label: string;
  /** The command the tab runs, and whose calls open it. Overview is api_info's, drawn from the page's data. */
  command: string;
  about: string;
  shows: string[];
  reads: string;
}

export const API_TABS: ApiTab[] = [
  {
    key: OVERVIEW_TAB,
    label: "Overview",
    command: "api_info",
    about: "Is this API failing its callers, on which route, and what do I fix first?",
    shows: ["Server errors a day", "Each route and the backend it calls", "What to fix first, and what it costs"],
    reads: "API Gateway's routes and stages, CloudWatch's AWS/ApiGateway numbers and a day of its access log",
  },
  {
    key: "errors",
    label: "Errors",
    command: "errors",
    about: "Which calls fail, and why?",
    shows: ["Failed calls grouped by status, error and route", "The Lambda run behind the newest"],
    reads: "CloudWatch's numbers and the stage's access log",
  },
  {
    key: "performance",
    label: "Performance",
    command: "performance",
    about: "Which routes are slow, and where does the time go?",
    shows: ["Each route's times", "The authorizer, the backend and API Gateway's own share"],
    reads: "The stage's access log",
  },
  {
    key: "calls",
    label: "Calls",
    command: "calls",
    about: "What did callers send, and what did they get back?",
    shows: ["Each call: when, its route, status and time", "Who sent it"],
    reads: "The stage's access log",
  },
  {
    key: "routes",
    label: "Routes",
    command: "routes",
    about: "What can be called, who may call it, and where does it go?",
    shows: ["Every route with its authorizer and backend", "A curl command to try each"],
    reads: "API Gateway's routes, integrations and authorizers",
  },
  {
    key: "stages",
    label: "Stages",
    command: "stages",
    about: "Where is it deployed, and how is each stage set up?",
    shows: ["Each stage's URL, throttle, logs and cache", "When it was deployed"],
    reads: "API Gateway's stages",
  },
];

const TAB_OF_COMMAND = new Map(API_TABS.map((tab) => [tab.command, tab.key]));
const TAKES_NO_STAGE = new Set(["stages"]);

/** The tab an address names, the Overview when it names none or one there isn't. */
export function apiTabOf(args: Record<string, string>): ApiTab {
  return API_TABS.find((tab) => tab.key === args.tab) ?? (API_TABS[0] as ApiTab);
}

/** The days an address asks for (days=), DEFAULT_DAYS when it asks for none or a number out of range. */
export function daysOf(args: Record<string, string>): number {
  const days = Number(args.days);
  const isUsable = Number.isInteger(days) && days >= 1 && days <= MOST_DAYS;
  return isUsable ? days : DEFAULT_DAYS;
}

/** An API's page on a tab (the Overview when ''), on a stage (its main one when ''), for `days` days. */
export function apiPage(name: string, tab = "", stage = "", days = DEFAULT_DAYS): string {
  const args: Record<string, string> = {};
  if (tab && tab !== OVERVIEW_TAB) args.tab = tab;
  if (stage) args.stage = stage;
  if (days !== DEFAULT_DAYS) args.days = String(days);
  return pageRoute(APIGATEWAY, API_KIND, name, args);
}

/** A tab's command's form texts: the API, and its stage when the command takes one. */
export function apiCommandArguments(name: string, tab: ApiTab, stage: string): Record<string, string> {
  const texts: Record<string, string> = { name };
  if (stage && !TAKES_NO_STAGE.has(tab.command)) texts.stage = stage;
  return texts;
}

function namedApi(action: Action): string {
  const named = action.kwargs?.name ?? action.args?.[0];
  return typeof named === "string" ? named : "";
}

function namedStage(action: Action): string {
  const named = action.kwargs?.stage;
  return typeof named === "string" ? named : "";
}

/**
 * Where a call in a finding goes on the page of the API `names` names (its name and ID): errors() -> the Errors tab,
 * performance() -> Performance, api_info() -> Overview; null for a CLI command, a call about another API or one with
 * no tab.
 */
export function apiPageForAction(names: string[], action: Action, stage = ""): string | null {
  if (action.cli || !action.command) return null;
  const tab = TAB_OF_COMMAND.get(action.command);
  const named = namedApi(action);
  const isAboutIt = named === "" || names.includes(named);
  if (!tab || !isAboutIt) return null;
  return apiPage(names[0] ?? named, tab, namedStage(action) || stage);
}

/** What a link to a finding's place on the page says. */
export function apiLabelFor(action: Action): string {
  const tab = API_TABS.find((each) => each.command === action.command);
  return tab ? `Open ${tab.label}` : "Open it";
}

/**
 * The verdict's buttons: Errors first when calls fail, Performance when they're slow, the fixes when there's one
 * worth doing, else the routes.
 */
export function apiVerdictLinks(page: ApiPage): { label: string; href: string; isPrimary: boolean }[] {
  const name = page.api.name;
  const stage = page.api.stage;
  const at = (tab: string) => apiPage(name, tab, stage, page.days);
  if (page.verdict.tone === "bad") {
    return [
      { label: "See why calls fail", href: at("errors"), isPrimary: true },
      { label: "Where the time goes", href: at("performance"), isPrimary: false },
    ];
  }
  if (isSlow(page)) {
    return [
      { label: "Where the time goes", href: at("performance"), isPrimary: true },
      { label: "Routes", href: at("routes"), isPrimary: false },
    ];
  }
  if (!page.numbers?.requests) return [{ label: "Stages", href: at("stages"), isPrimary: true }];
  return [
    { label: "Routes", href: at("routes"), isPrimary: page.verdict.tone !== "warn" },
    { label: "Recent calls", href: at("calls"), isPrimary: false },
  ];
}

/** Whether the slowest 5% of calls come close to the limit API Gateway waits. */
export function isSlow(page: ApiPage): boolean {
  const numbers = page.numbers;
  return Boolean(numbers?.p95_ms && numbers.p95_ms >= SLOW_ROUTE_SHARE * numbers.limit_ms);
}

/** The routes in the order the map stacks them: grouped by the backend they call, the backends in their order. */
export function mappedRoutes(page: ApiPage): RouteLine[] {
  const order = new Map(mappedBackends(page).map((backend, index) => [backend.key, index]));
  return [...page.routes].sort(
    (a, b) =>
      (order.get(a.backend) ?? 0) - (order.get(b.backend) ?? 0) ||
      a.path.localeCompare(b.path) ||
      a.method.localeCompare(b.method),
  );
}

/** The backends in the order the map stacks them: the ones in trouble first, then the busiest by routes. */
export function mappedBackends(page: ApiPage): Backend[] {
  const rank: Record<string, number> = { bad: 0, warn: 1 };
  return [...page.backends].sort(
    (a, b) => (rank[a.tone] ?? 2) - (rank[b.tone] ?? 2) || b.routes.length - a.routes.length,
  );
}

/** Where a backend opens: a Lambda function's page; null for the others. */
export function backendRoute(backend: Backend): string | null {
  return backend.kind === "Lambda" ? pageRoute("lambda_functions", "function", backend.label) : null;
}

/** A share in words: '2.9%', '0.04%', '0%'. */
export function percentWords(share: number): string {
  const percent = share * PERCENT;
  if (percent === 0) return "0%";
  return percent < 0.1 ? `${percent.toFixed(2)}%` : `${percent.toFixed(1)}%`;
}

/** A time in words: '240 ms', '2.4 s', '24 s'. */
export function msWords(ms: number | null): string {
  if (ms === null) return "—";
  if (ms < MS_PER_SECOND) return `${Math.round(ms)} ms`;
  const seconds = ms / MS_PER_SECOND;
  return seconds < 10 ? `${seconds.toFixed(1)} s` : `${Math.round(seconds)} s`;
}

/** A count in words: '2.1M', '612K', '940'. */
export function countWords(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  if (count >= 10_000) return `${Math.round(count / 1000)}K`;
  return count.toLocaleString("en-US");
}

/** What a route's line says about its numbers: '612K calls · 9.6% 5xx · p95 27 s', or '' when none were read. */
export function routeNumbersWords(route: RouteLine): string {
  if (route.calls === null) return "";
  const parts = [`${countWords(route.calls)} calls`];
  if (route.rate_5xx) parts.push(`${percentWords(route.rate_5xx)} 5xx`);
  if (route.p95_ms !== null) parts.push(`p95 ${msWords(route.p95_ms)}`);
  return parts.join(" · ");
}

/** The share of the average call API Gateway itself takes, the rest being the backend's (null when not read). */
export function gatewayShare(page: ApiPage): number | null {
  const numbers = page.numbers;
  if (!numbers?.latency_ms || numbers.integration_ms === null) return null;
  return Math.max(0, numbers.latency_ms - numbers.integration_ms) / numbers.latency_ms;
}
