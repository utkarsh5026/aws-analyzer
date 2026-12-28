/**
 * The pages the agent can be asked about beside its panel, besides Lambda's, S3's and a knowledge base's own reading in
 * lib/askFocus.ts: each thing's page (a table, an API, a queue, ...) with its tabs, each service's lists and tabs, and
 * what an address's options say is picked there (an execution, an index, a time range). A new page is a line here.
 */

import { API_KIND, API_LIST_PAGE, API_TABS, APIGATEWAY } from "./apiPage";
import type { FocusPart } from "./askFocus";
import { ATHENA, ATHENA_TABS, GLUE_TABLE_KIND } from "./athenaPage";
import { ECS, ECS_TABS, SERVICE_KIND, SERVICE_LIST_PAGE } from "./ecs";
import { EXECUTION_KIND, EXECUTION_TABS } from "./executionPage";
import { GLUE, JOB_KIND, JOB_LIST_PAGE, JOB_RUN_KIND, JOB_TABS } from "./glue";
import { IAM, ROLE_KIND, ROLE_LIST_PAGE, ROLE_TABS } from "./iam";
import { CLOUDWATCH_LOGS, LOGS_TABS } from "./logsPage";
import { MACHINE_KIND, MACHINE_TABS, MACHINES_PAGE, STEPFUNCTIONS } from "./machinePage";
import { MESSAGING, MESSAGING_TABS, QUEUE_KIND, RULE_KIND, TOPIC_KIND } from "./messagingPage";
import { DATABASE_KIND, DATABASE_LIST_PAGE, DATABASE_TABS, RDS } from "./rds";
import { REDSHIFT, WAREHOUSE_KIND, WAREHOUSE_LIST_PAGE, WAREHOUSE_TABS } from "./redshift";
import type { Route } from "./route";
import { SAGEMAKER_TABS, TRAINING_JOB_KIND } from "./sagemakerPage";
import { OPENSEARCH, STORE_KIND, STORE_LIST_PAGE, STORE_TABS } from "./storePage";
import { TABLE_LIST_PAGE } from "./tableList";
import { DYNAMODB, TABLE_KIND, TABLE_TABS } from "./tablePage";
import { SAGEMAKER } from "./thisMachine";
import { VPC, VPC_KIND, VPC_LIST_PAGE, VPC_TABS } from "./vpcPage";

interface Tab {
  key: string;
  label: string;
}

/** A thing's page: what the agent calls the thing, its tabs, and the tabs that are a kind of page of their own. */
export interface ThingPlace {
  key: string;
  tabs: Tab[];
  /** The address option its tab is in. */
  tabArg?: string;
  /** What the focus is called on a tab with questions of its own; the thing's own name on the others. */
  kinds?: Record<string, string>;
}

/** A page that lists a service's things, or a tab that is a page of the service's own. */
export interface ListPlace {
  kind: string;
  title: string;
}

const same = (...keys: string[]) => Object.fromEntries(keys.map((key) => [key, key]));

const THINGS: Record<string, ThingPlace> = {
  [`${STEPFUNCTIONS}/${MACHINE_KIND}`]: {
    key: "state_machine",
    tabs: MACHINE_TABS,
    kinds: same("executions", "failures", "definition"),
  },
  [`${APIGATEWAY}/${API_KIND}`]: {
    key: "api",
    tabs: API_TABS,
    kinds: { ...same("errors", "performance", "calls"), why: "errors" },
  },
  [`${DYNAMODB}/${TABLE_KIND}`]: { key: "table", tabs: TABLE_TABS, kinds: same("schema") },
  [`${MESSAGING}/${QUEUE_KIND}`]: { key: "queue", tabs: [] },
  [`${MESSAGING}/${TOPIC_KIND}`]: { key: "topic", tabs: [] },
  [`${MESSAGING}/${RULE_KIND}`]: { key: "rule", tabs: [] },
  [`${OPENSEARCH}/${STORE_KIND}`]: {
    key: "store",
    tabs: STORE_TABS,
    kinds: same("indexes", "documents", "search"),
  },
  [`${VPC}/${VPC_KIND}`]: { key: "vpc", tabs: VPC_TABS },
  [`${SAGEMAKER}/${TRAINING_JOB_KIND}`]: { key: "training_job", tabs: [] },
  [`${ATHENA}/${GLUE_TABLE_KIND}`]: { key: "glue_table", tabs: [] },
  [`${ECS}/${SERVICE_KIND}`]: { key: "service", tabs: ECS_TABS },
  [`${GLUE}/${JOB_KIND}`]: { key: "job", tabs: JOB_TABS },
  [`${IAM}/${ROLE_KIND}`]: { key: "role", tabs: ROLE_TABS },
  [`${RDS}/${DATABASE_KIND}`]: { key: "database", tabs: DATABASE_TABS },
  [`${REDSHIFT}/${WAREHOUSE_KIND}`]: { key: "warehouse", tabs: WAREHOUSE_TABS },
};

/** Pages about one run of a thing: which address option names the thing, and what each is called. */
export interface RunPlace {
  owner: string;
  ownerKey: string;
  key: string;
  tabs: { key: string; title: string }[];
}

const RUNS: Record<string, RunPlace> = {
  [`${STEPFUNCTIONS}/${EXECUTION_KIND}`]: {
    owner: "machine",
    ownerKey: "state_machine",
    key: "execution",
    tabs: EXECUTION_TABS,
  },
  [`${GLUE}/${JOB_RUN_KIND}`]: { owner: "job", ownerKey: "job", key: "job_run", tabs: [] },
};

function tabPlaces(service: string, tabs: Tab[]): Record<string, ListPlace> {
  return Object.fromEntries(tabs.map((tab) => [`${service}/${tab.key}`, { kind: tab.key, title: tab.label }]));
}

const LISTS: Record<string, ListPlace> = {
  "lambda_functions/list": { kind: "functions", title: "Functions" },
  "bedrock_kb/kbs": { kind: "knowledge_bases", title: "Knowledge bases" },
  "bedrock_kb/connections": { kind: "connections", title: "Connections" },
  [`${STEPFUNCTIONS}/${MACHINES_PAGE}`]: { kind: "machines", title: "State machines" },
  [`${APIGATEWAY}/${API_LIST_PAGE}`]: { kind: "apis", title: "APIs" },
  [`${DYNAMODB}/${TABLE_LIST_PAGE}`]: { kind: "tables", title: "Tables" },
  [`${OPENSEARCH}/${STORE_LIST_PAGE}`]: { kind: "stores", title: "Collections and domains" },
  [`${VPC}/${VPC_LIST_PAGE}`]: { kind: "vpcs", title: "VPCs" },
  [`${ECS}/${SERVICE_LIST_PAGE}`]: { kind: "services", title: "Services" },
  [`${GLUE}/${JOB_LIST_PAGE}`]: { kind: "jobs", title: "Jobs" },
  [`${IAM}/${ROLE_LIST_PAGE}`]: { kind: "roles", title: "Roles" },
  [`${RDS}/${DATABASE_LIST_PAGE}`]: { kind: "databases", title: "Databases" },
  [`${REDSHIFT}/${WAREHOUSE_LIST_PAGE}`]: { kind: "warehouses", title: "Warehouses" },
  ...tabPlaces(MESSAGING, MESSAGING_TABS),
  ...tabPlaces(ATHENA, ATHENA_TABS),
  ...tabPlaces(CLOUDWATCH_LOGS, LOGS_TABS),
  ...tabPlaces(SAGEMAKER, SAGEMAKER_TABS),
};

function firstListOf(service: string): ListPlace | null {
  const first = Object.keys(LISTS).find((place) => place.startsWith(`${service}/`));
  return first ? (LISTS[first] ?? null) : null;
}

/** The thing's page a route is, null for another. */
export function thingPlace(route: Route): ThingPlace | null {
  return THINGS[`${route.service}/${route.command.slice(1)}`] ?? null;
}

/** The page of one run of a thing a route is (an execution, a job's run), null for another. */
export function runPlace(route: Route): RunPlace | null {
  return RUNS[`${route.service}/${route.command.slice(1)}`] ?? null;
}

/** The list or tab a route is, a service's own address being its first; null for another. */
export function listPlace(route: Route): ListPlace | null {
  return route.command ? (LISTS[`${route.service}/${route.command}`] ?? null) : firstListOf(route.service);
}

const COUNTED_RE = /^(\d+)([mhdw])$/;
const UNIT_WORDS: Record<string, string> = { m: "minute", h: "hour", d: "day", w: "week" };

/** A time range an address names, in words: '7d' -> 'Last 7 days', '1h' -> 'Last hour', a date as 'Since 2026-10-01'. */
export function sinceWords(since: string): string {
  const counted = COUNTED_RE.exec(since);
  if (!counted) return `Since ${since}`;
  const [, amount = "", unit = ""] = counted;
  const word = UNIT_WORDS[unit] ?? unit;
  return Number(amount) === 1 ? `Last ${word}` : `Last ${amount} ${word}s`;
}

function rangePart(args: Record<string, string>): FocusPart[] {
  const { since = "", until = "", days = "" } = args;
  if (since && until) return [{ key: "range", value: `${since} to ${until}`, text: `${since} to ${until}` }];
  if (since) return [{ key: "range", value: since, text: sinceWords(since) }];
  if (/^\d+$/.test(days)) return [{ key: "range", value: `${days}d`, text: sinceWords(`${days}d`) }];
  return days ? [{ key: "range", value: days, text: days }] : [];
}

/** The options that name something picked or searched for, with what a person reads before the value. */
const PICKED: Record<string, string> = {
  execution: "",
  state: "state ",
  step: "step ",
  route: "",
  stage: "stage ",
  index: "index ",
  item: "item ",
  doc: "document ",
  query: "query ",
  queue: "",
  job: "",
  pipeline: "",
  run: "run ",
  task: "task ",
  member: "",
  workgroup: "workgroup ",
  database: "",
  crawler: "",
  table: "",
  groups: "",
  id: "",
  q: "search: ",
};

/** What an address's options say is on the page: its time range, then what's picked in it or searched for. */
export function pickedParts(args: Record<string, string>): FocusPart[] {
  const picked = Object.entries(PICKED).flatMap(([name, before]) => {
    const value = args[name];
    return value ? [{ key: name === "q" ? "search" : name, value, text: `${before}${value}` }] : [];
  });
  return [...rangePart(args), ...picked];
}
