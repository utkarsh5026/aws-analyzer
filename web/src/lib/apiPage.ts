/**
 * An API Gateway API's own page (`#/apigateway/@api/orders-api`): its tabs (each drawn from the page's own data), where
 * API Gateway's commands went (every one is a place on the page, or the list of APIs), where a call in a finding goes, the verdict's buttons, the map's sides (routes on the left, the backends they call on the right) and the words
 * the page puts on numbers.
 */

import type { ApiPage, Backend, RouteLine } from "../api/apigateway";
import type { Action } from "../blocks/types";
import { askedDays, type DayWindow, dayArgs, dayLimits } from "./dayWindow";
import { pageRoute, routeFor } from "./route";

export const APIGATEWAY = "apigateway";
export const API_KIND = "api";
/** The list of APIs: #/apigateway/apis, which the service's own address opens too. */
export const API_LIST_PAGE = "apis";
export const OVERVIEW_TAB = "overview";
export const WHY_TAB = "why";
export const TEST_TAB = "test";
/** Not a tab: whether a signed test call would be let in, read beside the Test tab. */
export const ACCESS_READ = "access";
export const CHECKUP_TAB = "checkup";
export const CHANGES_TAB = "changes";
export const DEFAULT_DAYS = 7;
export const MOST_DAYS = 30;
const USUAL: DayWindow = { days: DEFAULT_DAYS };
/** The days its pages can read. */
export const DAY_LIMITS = dayLimits("calendar", DEFAULT_DAYS, MOST_DAYS);

const PERCENT = 100;
const MS_PER_SECOND = 1000;
const SLOW_ROUTE_SHARE = 0.8;

/** One tab of an API's page: its address, what it says, and the command it took the place of. */
export interface ApiTab {
  key: string;
  label: string;
  /** The command whose calls open the tab, '' for a tab the notebook has no command for. */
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
    key: WHY_TAB,
    label: "Why it failed",
    command: "",
    about: "Someone got an error from this API. What does it mean, and how do I fix it?",
    shows: [
      "Where calls stop on their way in",
      "Every reason for the error, checked for you",
      "The command that fixes it",
    ],
    reads: "The API's settings and what's really deployed, its Lambda permissions, and a day of its access log",
  },
  {
    key: TEST_TAB,
    label: "Test",
    command: "",
    about: "Does this route work right now?",
    shows: [
      "A real call to a route that only reads, sent when you press Send",
      "How far it got, what came back, its log",
    ],
    reads: "The API's settings. Send calls your API; routes that can change data are only checked, never sent",
  },
  {
    key: CHECKUP_TAB,
    label: "Check-up",
    command: "",
    about: "Is every route set up to work, before anyone calls it?",
    shows: ["Each route at each check: deployed, who gets in, the backend's permission, its time limit, CORS"],
    reads: "The API's settings and its Lambda functions' policies. Nothing is called until you ask",
  },
  {
    key: CHANGES_TAB,
    label: "What changed",
    command: "",
    about: "It worked before. What changed around the day errors began?",
    shows: ["Deployments and function changes over the errors a day", "Edits not deployed yet, and how stages differ"],
    reads: "CloudWatch's numbers, the API's deployments and what each stage serves",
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

const COMMAND_TABS = API_TABS.filter((tab) => tab.command);
const TAB_OF_COMMAND = new Map(COMMAND_TABS.map((tab) => [tab.command, tab.key]));

/** The commands an API's page and the list of APIs do: every one API Gateway has on the page. */
export const API_COMMANDS = [API_LIST_PAGE, ...COMMAND_TABS.map((tab) => tab.command)];

/** The tabs that read a window of time, so since= and until= mean something on them. */
const WINDOWED_TABS = new Set(["errors", "performance", "calls"]);
const CALLS_TAB = "calls";
/** The statuses calls() takes that the Calls tab has a chip for; any other is searched for. */
const STATUS_CHIPS = new Set(["failed", "5xx", "4xx", "2xx"]);

/** The tab an address names, the Overview when it names none or one there isn't. */
export function apiTabOf(args: Record<string, string>): ApiTab {
  return API_TABS.find((tab) => tab.key === args.tab) ?? (API_TABS[0] as ApiTab);
}

/** The days an address asks for: since= and until=, the usual ones when it asks for none. */
export function daysOf(args: Record<string, string>): DayWindow {
  return askedDays(args, DAY_LIMITS);
}

/** An API's page on a tab (the Overview when ''), on a stage (its main one when ''), for `days` days. */
export function apiPage(name: string, tab = "", stage = "", days: DayWindow = USUAL): string {
  const args: Record<string, string> = {};
  if (tab && tab !== OVERVIEW_TAB) args.tab = tab;
  if (stage) args.stage = stage;
  Object.assign(args, dayArgs(days, DEFAULT_DAYS));
  return pageRoute(APIGATEWAY, API_KIND, name, args);
}

/** calls()'s status= and search= as the Calls tab keeps them: a chip (status=) and the search box (q=). */
function callsOptions(args: Record<string, string>): Record<string, string> {
  const status = (args.status ?? "").toLowerCase();
  if (STATUS_CHIPS.has(status)) return { status, q: args.search ?? "" };
  return { q: args.search || status };
}

function tabOptions(tab: string, args: Record<string, string>): Record<string, string> {
  if (!WINDOWED_TABS.has(tab)) return {};
  const window = { since: args.since ?? "", until: args.until ?? "" };
  return tab === CALLS_TAB ? { ...window, ...callsOptions(args) } : window;
}

/**
 * The place a command's form texts open: errors' for orders-api -> its Errors tab on the stage and window asked for,
 * calls' with status=5xx -> its Calls tab with that chip on; the list of APIs when they name none.
 */
export function apiPlaceOfCommand(command: string, args: Record<string, string>): string {
  const tab = TAB_OF_COMMAND.get(command);
  if (!tab || !args.name) return routeFor(APIGATEWAY, API_LIST_PAGE);
  const options: Record<string, string> = tab === OVERVIEW_TAB ? {} : { tab };
  if (args.stage) options.stage = args.stage;
  const days = daysOf(args);
  Object.assign(options, dayArgs(days, DEFAULT_DAYS));
  for (const [key, value] of Object.entries(tabOptions(tab, args))) if (value) options[key] = value;
  return pageRoute(APIGATEWAY, API_KIND, args.name, options);
}

/** A call's arguments as texts: the API it names first, then its options. */
function textsOf(action: Action): Record<string, string> {
  const texts: Record<string, string> = {};
  const first = action.args?.[0];
  if (typeof first === "string") texts.name = first;
  for (const [key, value] of Object.entries(action.kwargs ?? {})) if (value !== null) texts[key] = String(value);
  return texts;
}

/** The place a call in a report opens; null for a CLI command or one that isn't API Gateway's. */
export function apiPlaceOfCall(action: Action): string | null {
  if (action.cli || !action.command || !API_COMMANDS.includes(action.command)) return null;
  return apiPlaceOfCommand(action.command, textsOf(action));
}

/**
 * Where a call in a finding goes on the page of the API `names` names (its name and ID): errors() -> the Errors tab,
 * performance() -> Performance, api_info() -> Overview; null for a CLI command, a call about another API or one with
 * no tab.
 */
export function apiPageForAction(names: string[], action: Action, stage = ""): string | null {
  if (action.cli || !action.command) return null;
  const { name: named = "", ...options } = textsOf(action);
  const isAboutIt = named === "" || names.includes(named);
  if (!TAB_OF_COMMAND.has(action.command) || !isAboutIt) return null;
  return apiPlaceOfCommand(action.command, { stage, ...options, name: names[0] ?? named });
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
  const at = (tab: string) => apiPage(name, tab, stage, page);
  if (page.verdict.tone === "bad") {
    return [
      { label: "See why calls fail", href: at("errors"), isPrimary: true },
      { label: "What changed", href: at(CHANGES_TAB), isPrimary: false },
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
