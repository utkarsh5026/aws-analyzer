/**
 * What a Lambda function's Overview tab works out from its page (server/lambda_pages.py), none of it asking AWS: its
 * calls a day with the deploys marked, its monthly cost by part, the place a call in it opens, and where each box of
 * the Wired to diagram links (another function's page, a queue's or topic's report, a bucket in S3's browser).
 */

import type { DayUsage, FunctionPage, WireNode } from "../api/function";
import type { Command } from "../api/types";
import type { Action } from "../blocks/types";
import { browseRoute } from "./folder";
import { formTextsOf } from "./kbPages";
import { FUNCTION_TABS, functionPage, LAMBDA, LOGS_TAB, openRoute, pageForAction } from "./pages";
import { routeFor } from "./route";

const DAY_MS = 86_400_000;

/** One day of the calls chart: its date, calls and failed calls, and the deploys made that day. */
export interface ChartDay {
  day: string;
  calls: number;
  failed: number;
  deploys: string[];
}

/** One part of the monthly cost: what it's for, dollars, and its share of the whole (0 to 1). */
export interface CostPart {
  key: string;
  label: string;
  dollars: number;
  share: number;
}

const COST_LABELS: Record<string, string> = {
  requests: "Requests",
  compute: "Run time",
  logs: "Log ingestion",
  log_storage: "Log storage",
  provisioned: "Provisioned concurrency",
  ephemeral: "/tmp storage",
};

function dayKey(iso: string): string {
  return iso.slice(0, 10);
}

/** The page's days, oldest first, each with its numbers (none read is a day with no calls), its last day today. */
export function chartDays(page: FunctionPage): ChartDay[] {
  const daily = new Map((page.metrics?.daily ?? []).map((usage: DayUsage) => [dayKey(usage.start), usage]));
  const today = Math.floor(Date.parse(page.read_at) / DAY_MS);
  const deploys = deploysByDay(page);
  const days: ChartDay[] = [];
  for (let back = page.days - 1; back >= 0; back--) {
    const day = new Date((today - back) * DAY_MS).toISOString().slice(0, 10);
    const usage = daily.get(day);
    days.push({ day, calls: usage?.invocations ?? 0, failed: usage?.errors ?? 0, deploys: deploys.get(day) ?? [] });
  }
  return days;
}

function deploysByDay(page: FunctionPage): Map<string, string[]> {
  const byDay = new Map<string, string[]>();
  const mark = (iso: string | null, label: string) => {
    if (!iso) return;
    const day = dayKey(iso);
    byDay.set(day, [...(byDay.get(day) ?? []), label]);
  };
  for (const version of page.detail.versions) {
    if (version.version !== "$LATEST") mark(version.last_modified, `v${version.version}`);
  }
  const isOwnChange = !page.detail.versions.some(
    (version) => version.version !== "$LATEST" && version.last_modified === page.function.last_modified,
  );
  if (isOwnChange) mark(page.function.last_modified, "changed");
  return byDay;
}

/** The monthly cost's total, or null when no part of it is known. */
export function monthlyTotal(page: FunctionPage): number | null {
  const parts = Object.values(page.monthly_cost);
  return parts.length ? parts.reduce((sum, dollars) => sum + dollars, 0) : null;
}

/** The monthly cost's parts, largest first, without the ones that cost nothing. */
export function costParts(page: FunctionPage): CostPart[] {
  const total = monthlyTotal(page) ?? 0;
  const parts = Object.entries(page.monthly_cost).filter(([, dollars]) => dollars > 0);
  return parts
    .map(([key, dollars]) => ({
      key,
      label: COST_LABELS[key] ?? key.replaceAll("_", " "),
      dollars,
      share: total ? dollars / total : 0,
    }))
    .sort((one, other) => other.dollars - one.dollars);
}

function arnParts(arn: string): string[] {
  return arn.split(":");
}

function lastSegment(text: string): string {
  return text.split("/").at(-1) ?? text;
}

/**
 * Where a box of the diagram links: another function's page, a queue's, topic's or rule's report, a table's page, a bucket in S3's
 * browser, this function's Logs tab for its logs; '' for one with no page (a role, an API, an account).
 */
export function wireTarget(node: WireNode, functionName: string): string {
  if (node.kind === "Logs") return functionPage(functionName, LOGS_TAB);
  const parts = arnParts(node.arn);
  if (parts[0] !== "arn" || parts.length < 6) return "";
  const service = parts[2];
  const resource = parts.slice(5).join(":");
  if (service === "lambda" && parts[5] === "function") return functionPage(parts[6] ?? "");
  if (service === "sqs") return openRoute("messaging", "queue_info", { name: resource });
  if (service === "sns") return openRoute("messaging", "topic_info", { name: resource });
  if (service === "events" && resource.startsWith("rule/")) {
    return openRoute("messaging", "rule_info", { name: lastSegment(resource) });
  }
  if (service === "dynamodb") return openRoute("dynamodb", "table_info", { table: resource.split("/")[1] ?? "" });
  if (service === "s3") return browseRoute({ uri: `s3://${resource}/` });
  return "";
}

/** Where a call in the Overview goes: its tab on this function's page, else its command's page, run. */
export function overviewActionRoute(name: string, action: Action, commands: Command[]): string | null {
  const onPage = pageForAction(name, action);
  if (onPage) return onPage;
  const command = commands.find((each) => each.name === action.command);
  const texts = command ? formTextsOf(command, action) : null;
  return command && texts ? routeFor(LAMBDA, command.name, { ...texts, run: "1" }) : null;
}

/** What a button to a call's place on the page says: 'Open the Errors tab', or the call itself elsewhere. */
export function actionLabel(name: string, action: Action): string {
  const onPage = pageForAction(name, action);
  const tabKey = onPage ? (new URLSearchParams(onPage.split("?")[1] ?? "").get("tab") ?? "overview") : "";
  const tab = FUNCTION_TABS.find((each) => each.key === tabKey);
  return tab ? `Open ${tab.label}` : action.call;
}
