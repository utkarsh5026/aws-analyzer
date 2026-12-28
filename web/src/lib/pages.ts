/**
 * Things' own pages: a Lambda function's page (`#/lambda_functions/@function/orders-etl`) with its tabs, each the
 * command that draws it, and where a call goes on it. A report on the page names its calls (errors('orders-etl'),
 * logs('orders-etl', request_id='...')); one about this function opens its tab, with the call's options, so the
 * story of a failure stays on one page, and anything else leaves for its command's page.
 */

import type { Command, Service } from "../api/types";
import type { Action } from "../blocks/types";
import { API_COMMANDS, APIGATEWAY, apiPlaceOfCall, apiPlaceOfCommand } from "./apiPage";
import { ATHENA, athenaPage, athenaPageForAction } from "./athenaPage";
import { BEDROCK_CHAT } from "./bedrock";
import { S3 } from "./bucketPages";
import { ECS, servicePage } from "./ecs";
import { listPage } from "./functionList";
import { GLUE, jobPage } from "./glue";
import { IAM, rolePage } from "./iam";
import { BEDROCK_KB, kbPage } from "./kbPages";
import { MACHINE_COMMANDS, placeOfCall, placeOfCommand } from "./machineCommands";
import { STEPFUNCTIONS } from "./machinePage";
import { MESSAGING, messagingPlaceOfCall, messagingPlaceOfCommand } from "./messagingPage";
import { DATABASE_KIND, databasePage, RDS } from "./rds";
import { REDSHIFT, warehousePage } from "./redshift";
import { EVERY_REGION } from "./regions";
import { pageRoute, routeFor } from "./route";
import { S3_COMMANDS, s3PlaceOfCall, s3PlaceOfCommand } from "./s3Analytics";
import { MACHINE_TAB, sagemakerPage, sagemakerPageForAction } from "./sagemakerPage";
import { OPENSEARCH, STORE_LIST_PAGE, storePageForAction } from "./storePage";
import { TABLE_LIST_PAGE } from "./tableList";
import { DYNAMODB, tablePageForAction, tablePageForCommand } from "./tablePage";
import { SAGEMAKER } from "./thisMachine";
import { VPC, VPC_COMMANDS, vpcPlaceOfCall, vpcPlaceOfCommand } from "./vpcPage";

export const LAMBDA = "lambda_functions";
export const FUNCTION_KIND = "function";
export const FIRST_TAB = "overview";
export const SETTINGS_TAB = "settings";
export const LOGS_TAB = "logs";
export const PERFORMANCE_TAB = "performance";
export const COST_TAB = "cost";
export const CODE_TAB = "code";
export const ERRORS_TAB = "errors";
export const INVOKE_TAB = "invoke";
export const CHANGES_TAB = "changes";

/**
 * Commands a page of the service's own does better, left out of its menus (the side, the service's page, the
 * command switcher and Ctrl K): Lambda's Functions page lists every function, and each function's page is
 * function_info() and more, with errors(), logs(), performance(), code() and diff() as its tabs; how_it_works() is
 * the agent's /explain-code, asked from the page; runs() is the Logs tab's queries, sort and grouping.
 * S3's browser (#/s3/browse) is buckets(), ls(), find() and a file's preview(), document(), head(), link() and history(); its
 * Analytics (lib/s3Analytics.ts) overview(), summary(), tree(), largest(), duplicates(), what_if() and the like; and a bucket's page the rest.
 * They stay in the catalog, so a report's call to them, a quick look's Open and an old address still work (a call
 * about the function opens its tab). API Gateway's list (#/apigateway/apis) is apis(), and an API's page the rest, a tab each; the VPC list
 * (#/vpc/vpcs) is vpcs(), and a VPC's page the rest; so neither has commands beside it. The knowledge base list (#/bedrock_kb/kbs) is kbs(), and a
 * knowledge base's page the rest: kb_info(), files(), syncs(), search(), compare() and evaluate() as tabs, and the Chat
 * page ask(), follow_up() and models(); so Bedrock knowledge bases have no commands beside them at all. Nor has OpenSearch: its list
 * (#/opensearch/stores) is overview(), and a domain's or collection's page indexes(), index_info(), sample() and search(). Nor has messaging: its
 * page (ui/messaging/) is overview() and dead_letters() as tabs beside its lists, and a queue's, topic's or rule's own page
 * queue_info(), topic_info() and rule_info(), with follow() as the map on it. Nor has Athena: its
 * page (ui/athena/) is overview(), queries(), query(), expensive(), failures(), catalog(), crawlers() and query_code()
 * as tabs, and a catalog table's page table_info(). Nor has Step Functions: its list (#/stepfunctions/machines) is
 * overview(), and lib/machineCommands.ts says where on a state machine's and an execution's page the rest went. Nor has DynamoDB: its list (#/dynamodb/tables) is tables(), and a
 * table's page table_info(), with scan(), sample(), query(), more(), get() and count() as its Items tab, schema(),
 * value_counts() and largest() as its Schema tab, and sql() as its PartiQL tab. Bedrock's Chat page (ui/chat/) is ask(), retrieve() (its Search only) and new_chat(), its
 * History transcript() and last(), to read, copy or download, and its settings popup settings(), set(), unset() and fields();
 * its Models page is models(). Its Test page (ui/bedrock/TestPage.tsx) lists the rest, with use() and set(), which pick
 * what the test runs ask (request() and code() show the test runs' setup too, not the page's chat).
 */
const DONE_BY_PAGES: Record<string, ReadonlySet<string>> = {
  [LAMBDA]: new Set([
    "functions",
    "function_info",
    "errors",
    "logs",
    "runs",
    "performance",
    "code",
    "diff",
    "how_it_works",
  ]),
  [S3]: new Set(S3_COMMANDS),
  [APIGATEWAY]: new Set(API_COMMANDS),
  [VPC]: new Set(VPC_COMMANDS),
  [BEDROCK_KB]: new Set([
    "kbs",
    "use",
    "kb_info",
    "files",
    "file",
    "search_file",
    "syncs",
    "documents",
    "unsynced",
    "search",
    "chunk",
    "link",
    "ask",
    "follow_up",
    "models",
    "compare",
    "evaluate",
  ]),
  [STEPFUNCTIONS]: new Set(MACHINE_COMMANDS),
  [OPENSEARCH]: new Set(["overview", "use", "indexes", "index_info", "sample", "search"]),
  [DYNAMODB]: new Set([
    "tables",
    "table_info",
    "scan",
    "query",
    "more",
    "get",
    "sample",
    "sql",
    "schema",
    "value_counts",
    "largest",
    "count",
  ]),
  [BEDROCK_CHAT]: new Set([
    "use",
    "kbs",
    "files",
    "models",
    "ask",
    "retrieve",
    "new_chat",
    "transcript",
    "last",
    "settings",
    "set",
    "unset",
    "fields",
    "request",
    "code",
  ]),
  [ATHENA]: new Set([
    "overview",
    "queries",
    "query",
    "query_code",
    "expensive",
    "failures",
    "catalog",
    "table_info",
    "crawlers",
  ]),
  [SAGEMAKER]: new Set([
    "instance",
    "disk",
    "envs",
    "running",
    "access",
    "training_jobs",
    "training_job",
    "endpoints",
    "pipelines",
    "pipeline_run",
  ]),
  messaging: new Set(["overview", "dead_letters", "queue_info", "topic_info", "rule_info", "follow"]),
};

/** The service's commands its menus list: all of them but the ones a page of its own does better. */
export function listedCommands(service: Service): Command[] {
  const done = DONE_BY_PAGES[service.key];
  return done ? service.commands.filter((command) => !done.has(command.name)) : service.commands;
}

/** One tab of a function's page: what the address calls it, what it says, and the command that draws it. */
export interface PageTab {
  key: string;
  label: string;
  /** The command whose calls open this tab ('' for none: Logs and Cost, which the page draws itself). */
  command: string;
  /** What the tab answers, in one sentence: its hover card's first line. */
  about: string;
  /** What's on it, a few words each. */
  shows: string[];
  /** Where it reads from. */
  reads: string;
}

export const FUNCTION_TABS: PageTab[] = [
  {
    key: FIRST_TAB,
    label: "Overview",
    command: "function_info",
    about: "Is this function healthy, and how is it set up?",
    shows: ["Calls, errors and run time at a glance", "What calls it and where its results go", "What to fix first"],
    reads: "Lambda's settings and CloudWatch's numbers",
  },
  {
    key: SETTINGS_TAB,
    label: "Settings",
    command: "",
    about: "How is it set up, and what should change?",
    shows: [
      "Every setting in plain words: runtime, layers, memory, VPC, role, environment",
      "What happens when it fails, and where its logs go",
      "The command that changes each one worth changing",
    ],
    reads: "Lambda's settings, its triggers and its log group",
  },
  {
    key: ERRORS_TAB,
    label: "Errors",
    command: "errors",
    about: "Why did it fail, and is it still failing?",
    shows: [
      "Each cause with how often and since when",
      "What to do about each one",
      "What happened to the failed events",
    ],
    reads: "CloudWatch Logs and metrics",
  },
  {
    key: LOGS_TAB,
    label: "Logs",
    command: "",
    about: "What happened in each run, line by line?",
    shows: [
      "Its runs, newest first",
      "Search by words or fields (duration > 5s)",
      "A run's lines, errors as tracebacks",
    ],
    reads: "CloudWatch Logs",
  },
  {
    key: PERFORMANCE_TAB,
    label: "Performance",
    command: "performance",
    about: "How long do its runs take, and how close is it to its limits?",
    shows: ["Every run's time against the timeout", "Cold starts against warm ones", "Memory used, and a size to try"],
    reads: "CloudWatch Logs' REPORT lines",
  },
  {
    key: COST_TAB,
    label: "Cost",
    command: "",
    about: "What does it cost a month, and what would another memory size cost?",
    shows: ["The cost part by part, with the prices used", "A memory what-if"],
    reads: "CloudWatch's numbers and Lambda's list prices",
  },
  {
    key: CODE_TAB,
    label: "Code",
    command: "code",
    about: "What does its code do?",
    shows: ["Its package's files as a tree", "Search like grep", "Where a Python name is defined and used"],
    reads: "its deployment package, downloaded once",
  },
  {
    key: CHANGES_TAB,
    label: "Changes",
    command: "diff",
    about: "What changed between two versions, and could it be why it fails?",
    shows: [
      "Its code line by line, old against new",
      "Settings, libraries and AWS calls that are different",
      "What in the change fails runs by itself",
    ],
    reads: "both versions' deployment packages and settings",
  },
  {
    key: INVOKE_TAB,
    label: "Invoke",
    command: "invoke",
    about: "What happens when I run it with these events?",
    shows: [
      "Events its own runs logged, and ones shaped like what calls it",
      "Every call side by side, with its log lines as it runs",
      "How each call went, what it returned and the command that makes it",
    ],
    reads: "Lambda Invoke (it runs the function) and CloudWatch Logs",
  },
];

const TAB_OF_COMMAND = new Map(FUNCTION_TABS.filter((tab) => tab.command).map((tab) => [tab.command, tab.key]));
const LOGS_COMMAND = "logs";
const LOGS_OPTIONS: Record<string, string> = { request_id: "request", since: "since", search: "search" };

/** The tab an address names, the first when it names none or one there isn't. */
export function tabOf(args: Record<string, string>): PageTab {
  return FUNCTION_TABS.find((tab) => tab.key === args.tab) ?? (FUNCTION_TABS[0] as PageTab);
}

/** A function's page, on a tab (the first when '') with options for it. */
export function functionPage(name: string, tab = "", options: Record<string, string> = {}): string {
  return pageRoute(LAMBDA, FUNCTION_KIND, name, tab && tab !== FIRST_TAB ? { tab, ...options } : options);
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

/** The options each command's tab reads, by the command's own names for them: runs(where=...) is the Logs tab's search. */
const TAB_OPTIONS: Record<string, { tab: string; options: Record<string, string> }> = {
  function_info: { tab: FIRST_TAB, options: {} },
  errors: { tab: ERRORS_TAB, options: { since: "since" } },
  performance: { tab: PERFORMANCE_TAB, options: { since: "since" } },
  logs: { tab: LOGS_TAB, options: LOGS_OPTIONS },
  runs: { tab: LOGS_TAB, options: { since: "since", where: "search", sort: "sort", group_by: "group" } },
  code: { tab: CODE_TAB, options: { file: "file" } },
  diff: { tab: CHANGES_TAB, options: { old: "old", new: "new" } },
};
const FUNCTIONS_COMMAND = "functions";
/** What a Lambda call's values are when it doesn't name them: code('etl', 'app.py') is a name, then a file. */
const LAMBDA_IN_ORDER = ["name", "file"];
const VERSIONS_IN_ORDER = ["name", "old", "new"];

/** A time a tab can read: a moment ('2026-12-25T14:00Z') as its whole day, which holds it; any other as it is. */
function asTabTime(since: string): string {
  return /^\d{4}-\d{2}-\d{2}[T ]/.test(since) ? since.slice(0, "2026-12-25".length) : since;
}

/** The function list for functions(regions=...): one region's, or every region's when it names several. */
function functionListPlace(regions: string): string {
  const isOneRegion = /^[a-z0-9-]*$/.test(regions);
  return listPage(isOneRegion ? regions : EVERY_REGION);
}

/**
 * Where a Lambda command's address goes: functions() -> the function list, one about a function -> its tab on the
 * function's page, with the options that tab reads (the list when it names no function). Null, so its report is drawn,
 * for a command no page does (how_it_works) and for a name in another region, since a function's page reads the
 * server's own unless it's named by its ARN.
 */
function lambdaPlaceOfCommand(command: string, args: Record<string, string>): string | null {
  if (command === FUNCTIONS_COMMAND) return functionListPlace(args.regions ?? "");
  const place = TAB_OPTIONS[command];
  if (!place) return null;
  if (!args.name) return listPage();
  const isElsewhere = Boolean(args.region) && !args.name.startsWith("arn:");
  if (isElsewhere) return null;
  const given: Record<string, string> = { ...args, since: asTabTime(args.since ?? "") };
  const options = Object.entries(place.options).map(([option, onPage]) => [onPage, given[option] ?? ""]);
  return functionPage(args.name, place.tab, Object.fromEntries(options));
}

/** Where a Lambda call in a report goes (errors('orders-etl', since='7d') -> its Errors tab), or null to run it. */
function lambdaPlaceOfCall(action: Action): string | null {
  const args = optionsOf(action);
  if (!action.command || action.cli || args === null) return null;
  const inOrder = action.command === "diff" ? VERSIONS_IN_ORDER : LAMBDA_IN_ORDER;
  for (const [index, value] of (action.args ?? []).entries()) {
    const name = inOrder[index];
    const text = asText(value);
    if (!name || text === null) return null;
    args[name] = text;
  }
  return lambdaPlaceOfCommand(action.command, args);
}

/** An old report's options without its address's run=1, which said to run it, not which pipeline run to show. */
function withoutRunFlag(args: Record<string, string>): Record<string, string> {
  const { run: _flag, ...options } = args;
  return options;
}

/**
 * The page a command's address is about, when it has one: a Lambda command's -> its tab on the function's page, kb_info's for a
 * knowledge base -> its page, an S3 command's -> its place in the browser, its Analytics or the bucket's page, a VPC or API Gateway command's -> its tab on
 * the VPC's or API's page, or the list when it names none, a DynamoDB command's -> its table's, or the list when it names none, an OpenSearch command's -> its store's,
 * or the list when it names none (a Step Functions one likewise), and an Athena command's -> its tab or its table's page,
 * and a messaging one -> its tab or the queue's, topic's or rule's own page.
 */
export function pageForCommand(service: string, command: string, args: Record<string, string>): string | null {
  if (service === LAMBDA) return lambdaPlaceOfCommand(command, args);
  const isKbInfo = service === BEDROCK_KB && command === "kb_info" && Boolean(args.kb);
  if (isKbInfo) return kbPage(args.kb as string);
  if (service === ECS && command === "service") return args.name ? servicePage(args.name) : null;
  if (service === RDS && command === DATABASE_KIND) return args.name ? databasePage(args.name) : null;
  if (service === REDSHIFT && command === "warehouse") return args.name ? warehousePage(args.name) : null;
  if (service === IAM && command === "role") return args.name ? rolePage(args.name) : null;
  if (service === GLUE && command === "job") return args.name ? jobPage(args.name) : null;
  if (service === VPC) return vpcPlaceOfCommand(command, args);
  if (service === MESSAGING) return messagingPlaceOfCommand(command, args);
  if (service === APIGATEWAY) return apiPlaceOfCommand(command, args);
  if (service === STEPFUNCTIONS) return placeOfCommand(command, args);
  if (service === DYNAMODB) return tablePageForCommand(command, args) ?? routeFor(DYNAMODB, TABLE_LIST_PAGE);
  if (service === OPENSEARCH)
    return storePageForAction({ call: command, command, kwargs: args }) ?? routeFor(OPENSEARCH, STORE_LIST_PAGE);
  if (service === ATHENA) return athenaPageForAction({ call: command, command, kwargs: args }) ?? athenaPage();
  if (service === SAGEMAKER)
    return (
      sagemakerPageForAction({ call: command, command, kwargs: withoutRunFlag(args) }) ?? sagemakerPage(MACHINE_TAB)
    );
  return service === S3 ? s3PlaceOfCommand(command, args) : null;
}

/** Where a link to a thing goes: its own page when it has one, else its command's report, run when opened. */
export function openRoute(service: string, command: string, args: Record<string, string>): string {
  return pageForCommand(service, command, args) ?? routeFor(service, command, { ...args, run: "1" });
}

/**
 * The page a DynamoDB call in a report opens instead of running: table_info('orders') -> the table's page,
 * query('orders', 'USER#1') -> those items on it, an OpenSearch call -> its place on its store's page, an Athena
 * or SageMaker one -> its tab, a Step Functions one -> its state machine's or execution's page, a VPC or API Gateway one -> its
 * tab on the VPC's or API's page, a Lambda one -> its tab on the function's page, an S3 one -> its place in the browser or on the bucket's page; null for a call that has none, or another service's.
 */
export function pageForCall(service: string, action: Action): string | null {
  if (service === MESSAGING) return messagingPlaceOfCall(action);
  if (service === OPENSEARCH) return storePageForAction(action);
  if (service === ATHENA) return athenaPageForAction(action);
  if (service === SAGEMAKER) return sagemakerPageForAction(action);
  if (service === STEPFUNCTIONS) return placeOfCall(action);
  if (service === VPC) return vpcPlaceOfCall(action);
  if (service === APIGATEWAY) return apiPlaceOfCall(action);
  if (service === S3) return s3PlaceOfCall(action);
  if (service === LAMBDA) return lambdaPlaceOfCall(action);
  if (service !== DYNAMODB) return null;
  return action.command === "tables" ? routeFor(DYNAMODB, TABLE_LIST_PAGE) : tablePageForAction(action);
}
