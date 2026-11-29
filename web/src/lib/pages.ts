/**
 * Things' own pages: a Lambda function's page (`#/lambda_functions/@function/orders-etl`) with its tabs, each the
 * command that draws it, and where a call goes on it. A report on the page names its calls (errors('orders-etl'),
 * logs('orders-etl', request_id='...')); one about this function opens its tab, with the call's options, so the
 * story of a failure stays on one page, and anything else leaves for its command's page.
 */

import type { Action } from "../blocks/types";
import { BEDROCK_KB, kbPage } from "./kbPages";
import { pageRoute, routeFor } from "./route";

export const LAMBDA = "lambda_functions";
export const FUNCTION_KIND = "function";
export const FIRST_TAB = "overview";
export const LOGS_TAB = "logs";
export const PERFORMANCE_TAB = "performance";
export const COST_TAB = "cost";
export const CODE_TAB = "code";

/** One tab of a function's page: what the address calls it, what it says, and the command that draws it. */
export interface PageTab {
  key: string;
  label: string;
  /** The command whose calls open this tab ('' for none: Logs and Cost, which the page draws itself). */
  command: string;
}

export const FUNCTION_TABS: PageTab[] = [
  { key: FIRST_TAB, label: "Overview", command: "function_info" },
  { key: "errors", label: "Errors", command: "errors" },
  { key: LOGS_TAB, label: "Logs", command: "" },
  { key: PERFORMANCE_TAB, label: "Performance", command: "performance" },
  { key: COST_TAB, label: "Cost", command: "" },
  { key: CODE_TAB, label: "Code", command: "code" },
];

const TAB_OF_COMMAND = new Map(FUNCTION_TABS.filter((tab) => tab.command).map((tab) => [tab.command, tab.key]));
const LOGS_COMMAND = "logs";
const LOGS_OPTIONS: Record<string, string> = { request_id: "request", since: "since", search: "search" };
const PAGE_ONLY = new Set(["tab", "request"]);

/** The tab an address names, the first when it names none or one there isn't. */
export function tabOf(args: Record<string, string>): PageTab {
  return FUNCTION_TABS.find((tab) => tab.key === args.tab) ?? (FUNCTION_TABS[0] as PageTab);
}

/** A function's page, on a tab (the first when '') with options for it. */
export function functionPage(name: string, tab = "", options: Record<string, string> = {}): string {
  return pageRoute(LAMBDA, FUNCTION_KIND, name, tab && tab !== FIRST_TAB ? { tab, ...options } : options);
}

/** A tab's options as its command's form texts: the address's, without what only the page reads (tab, request). */
export function commandArguments(name: string, args: Record<string, string>): Record<string, string> {
  const options = Object.entries(args).filter(([key]) => !PAGE_ONLY.has(key));
  return { name, ...Object.fromEntries(options) };
}

/** A call's option as a form box holds it, or null for one a box can't (a list, a dict). */
function asText(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  if (typeof value === "boolean") return value ? "True" : "False";
  return null;
}

function optionsOf(action: Action): Record<string, string> | null {
  const options: Record<string, string> = {};
  for (const [key, value] of Object.entries(action.kwargs ?? {})) {
    const text = asText(value);
    if (text === null) return null;
    options[key] = text;
  }
  return options;
}

function logsOptions(options: Record<string, string>): Record<string, string> | null {
  const kept: Record<string, string> = {};
  for (const [key, value] of Object.entries(options)) {
    const pageKey = LOGS_OPTIONS[key];
    if (!pageKey) return null;
    kept[pageKey] = value;
  }
  return kept;
}

/**
 * Where a call goes on `name`'s page: errors('orders-etl', since='7d') -> its Errors tab with since=7d,
 * logs('orders-etl', request_id='...') -> its Logs tab with that run open; null for a call about another function,
 * one with more than the name in order, or a command with no tab.
 */
export function pageForAction(name: string, action: Action): string | null {
  const isAboutIt = action.args?.length === 1 && action.args[0] === name;
  const options = optionsOf(action);
  if (!isAboutIt || !action.command || options === null) return null;
  if (action.command === LOGS_COMMAND) {
    const logs = logsOptions(options);
    return logs ? functionPage(name, LOGS_TAB, logs) : null;
  }
  const tab = TAB_OF_COMMAND.get(action.command);
  return tab ? functionPage(name, tab, options) : null;
}

/**
 * The page a command's address is about, when it has one: function_info's for a function -> its page, kb_info's for a
 * knowledge base -> its page.
 */
export function pageForCommand(service: string, command: string, args: Record<string, string>): string | null {
  const isFunctionInfo = service === LAMBDA && command === "function_info" && Boolean(args.name);
  if (isFunctionInfo) return functionPage(args.name as string);
  const isKbInfo = service === BEDROCK_KB && command === "kb_info" && Boolean(args.kb);
  return isKbInfo ? kbPage(args.kb as string) : null;
}

/** Where a link to a thing goes: its own page when it has one, else its command's report, run when opened. */
export function openRoute(service: string, command: string, args: Record<string, string>): string {
  return pageForCommand(service, command, args) ?? routeFor(service, command, { ...args, run: "1" });
}
