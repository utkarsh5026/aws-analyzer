/**
 * What an open tab's hover card says about it: what kind of place it is (a function's page on its Errors tab, a
 * report, the bucket browser) and the options its address holds, so a row of tabs cut short by their width still
 * says which is which.
 */

import { API_KIND, apiTabOf } from "./apiPage";
import { ATHENA, ATHENA_TABS, GLUE_TABLE_KIND } from "./athenaPage";
import { BEDROCK_TABS } from "./bedrock";
import { S3 } from "./bucketPages";
import { functionLabel, functionsOpen, isWorkspace, NO_FUNCTION } from "./codeWorkspace";
import { ecsTabOf, SERVICE_KIND } from "./ecs";
import { EXECUTION_KIND } from "./executionPage";
import { FILE_KIND, uriOfPage } from "./filePage";
import { JOB_KIND, JOB_RUN_KIND, jobTabOf } from "./glue";
import { ROLE_KIND, roleTabOf } from "./iam";
import { BEDROCK_KB, KB_KIND, kbTabOf } from "./kbPages";
import { CLOUDWATCH_LOGS, LOGS_TABS } from "./logsPage";
import { MACHINE_KIND, machineTabOf } from "./machinePage";
import { MESSAGING, MESSAGING_TABS, QUEUE_KIND, RULE_KIND, TOPIC_KIND } from "./messagingPage";
import { FUNCTION_KIND, tabOf } from "./pages";
import { DATABASE_KIND, databaseTabOf } from "./rds";
import { WAREHOUSE_KIND, warehouseTabOf } from "./redshift";
import { isPage, type Route } from "./route";
import { RUN_KIND } from "./runPage";
import { isAnalytics, lookOf } from "./s3Analytics";
import { SAGEMAKER_TABS, TRAINING_JOB_KIND } from "./sagemakerPage";
import { STORE_KIND, storeTabOf } from "./storePage";
import { TABLE_KIND, tableTabOf } from "./tablePage";
import { SAGEMAKER } from "./thisMachine";
import { VPC_KIND, vpcTabOf } from "./vpcPage";
import { WHATS_NEW_PAGE } from "./whatsNew";

export interface TipFact {
  label: string;
  value: string;
}

export interface OpenTabAbout {
  /** What kind of place it is, in a few words. */
  kind: string;
  /** The options its address holds, as a form would name them. */
  facts: TipFact[];
}

const PAGE_KINDS: Record<string, string> = {
  [FUNCTION_KIND]: "Lambda function",
  [RUN_KIND]: "One Lambda run",
  [FILE_KIND]: "S3 file",
  [KB_KIND]: "Knowledge base",
  [VPC_KIND]: "VPC",
  [SERVICE_KIND]: "ECS service",
  [JOB_KIND]: "Glue job",
  [DATABASE_KIND]: "RDS database",
  [WAREHOUSE_KIND]: "Redshift warehouse",
  [ROLE_KIND]: "IAM role",
  [JOB_RUN_KIND]: "One Glue job run",
  [API_KIND]: "API",
  [MACHINE_KIND]: "State machine",
  [EXECUTION_KIND]: "Execution",
  [TABLE_KIND]: "DynamoDB table",
  [STORE_KIND]: "OpenSearch",
  [GLUE_TABLE_KIND]: "Glue Data Catalog table",
  [TRAINING_JOB_KIND]: "SageMaker training job",
  [QUEUE_KIND]: "SQS queue",
  [TOPIC_KIND]: "SNS topic",
  [RULE_KIND]: "EventBridge rule",
};

const PLACES: Record<string, string> = {
  "s3/browse": "Buckets and files to click through",
  "ecs/services": "Every ECS service in the region",
  "glue/jobs": "Every Glue job in the region",
  "rds/databases": "Every RDS and Aurora database in the region",
  "redshift/warehouses": "Every Redshift warehouse in the region",
  "iam/roles": "Every IAM role in the account",
  "lambda_functions/": "Every function in a region",
  "lambda_functions/list": "Every function in a region",
  "lambda_functions/editor": "Several functions' code, read together",
  ...Object.fromEntries(BEDROCK_TABS.map((tab) => [`${BEDROCK_KB}/${tab.key}`, `Bedrock · ${tab.label} page`])),
  ...Object.fromEntries(ATHENA_TABS.map((tab) => [`${ATHENA}/${tab.key}`, `Athena & Glue · ${tab.label} tab`])),
  ...Object.fromEntries(SAGEMAKER_TABS.map((tab) => [`${SAGEMAKER}/${tab.key}`, `SageMaker · ${tab.label} tab`])),
  ...Object.fromEntries(MESSAGING_TABS.map((tab) => [`${MESSAGING}/${tab.key}`, `Messaging · ${tab.label} tab`])),
  ...Object.fromEntries(
    LOGS_TABS.map((tab) => [`${CLOUDWATCH_LOGS}/${tab.key}`, `CloudWatch Logs · ${tab.label} tab`]),
  ),
};

/** What only the page reads, or what the kind already says. */
const UNSAID = new Set(["run", "tab", "view", "look", "ref", "started", "step", "at", "task"]);

function pageKind(route: Route): string {
  const kind = route.command.slice(1);
  const thing = PAGE_KINDS[kind] ?? `${kind[0]?.toUpperCase() ?? ""}${kind.slice(1)}`;
  if (kind === FUNCTION_KIND) return `${thing} · ${tabOf(route.args).label} tab`;
  if (kind === KB_KIND) return `${thing} · ${kbTabOf(route.args).label} tab`;
  if (kind === VPC_KIND) return `${thing} · ${vpcTabOf(route.args).label} tab`;
  if (kind === SERVICE_KIND) return `${thing} · ${ecsTabOf(route.args).label} tab`;
  if (kind === JOB_KIND) return `${thing} · ${jobTabOf(route.args).label} tab`;
  if (kind === DATABASE_KIND) return `${thing} · ${databaseTabOf(route.args).label} tab`;
  if (kind === WAREHOUSE_KIND) return `${thing} · ${warehouseTabOf(route.args).label} tab`;
  if (kind === ROLE_KIND) return `${thing} · ${roleTabOf(route.args).label} tab`;
  if (kind === API_KIND) return `${thing} · ${apiTabOf(route.args).label} tab`;
  if (kind === MACHINE_KIND) return `${thing} · ${machineTabOf(route.args).label} tab`;
  if (kind === TABLE_KIND) return `${thing} · ${tableTabOf(route.args).label} tab`;
  if (kind === STORE_KIND) return `${thing} · ${storeTabOf(route.args).label} tab`;
  return `${thing} page`;
}

function kindOf(route: Route): string {
  if (route.service === S3 && route.command === "browse" && isAnalytics(route.args))
    return `S3 Analytics · ${route.args.uri ? lookOf(route.args).label : "every bucket"}`;
  if (!route.service) return "Search every service";
  if (isPage(route)) return pageKind(route);
  if (route.service === WHATS_NEW_PAGE) return "What each release changed";
  const place = PLACES[`${route.service}/${route.command}`];
  if (place) return place;
  return route.command ? `Report: ${route.command}()` : "Service page: its commands and what needs attention";
}

/** What an open tab is: its kind of place and the options its address holds. */
export function openTabAbout(route: Route): OpenTabAbout {
  if (isWorkspace(route)) {
    const functions = functionsOpen(NO_FUNCTION, route.args).map(functionLabel);
    return { kind: kindOf(route), facts: functions.length ? [{ label: "open", value: functions.join(", ") }] : [] };
  }
  const facts = Object.entries(route.args)
    .filter(([label, value]) => !UNSAID.has(label) && value !== "")
    .map(([label, value]) => ({ label, value }));
  if (route.service === S3 && route.command === `@${FILE_KIND}`)
    facts.push({ label: "path", value: uriOfPage(route.name) });
  return { kind: kindOf(route), facts };
}
