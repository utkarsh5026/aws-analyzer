/**
 * Where what a state machine calls opens: a Lambda function, DynamoDB table, SQS queue, S3 bucket, knowledge base ...
 * on its own page or report in this app, a thing the app has no page for (a Glue job, a secret) or in another region
 * on its AWS console page, and a call whose target is chosen at run time on its service's page.
 */

import type { Callee } from "../api/stepfunctions";
import { apiPage } from "./apiPage";
import { bucketPage } from "./bucketPages";
import { kbPage } from "./kbPages";
import { executionRoute, machinePage } from "./machinePage";
import { messagingPage } from "./messagingPage";
import { functionPage, openRoute } from "./pages";
import { routeFor } from "./route";
import { vpcPage } from "./vpcPage";

export interface CalleeLink {
  href: string;
  /** Whether it leaves the app, for the AWS console. */
  isConsole: boolean;
}

const GEOGRAPHY = /^(us|eu|apac|jp|au|ca|us-gov|global)\./;
const RUN = { run: "1" };

const PAGE_OF_KIND: Record<string, (name: string) => string> = {
  function: (name) => functionPage(name),
  table: (table) => openRoute("dynamodb", "table_info", { table }),
  queue: (name) => openRoute("messaging", "queue_info", { name }),
  topic: (name) => openRoute("messaging", "topic_info", { name }),
  rule: (name) => openRoute("messaging", "rule_info", { name }),
  bus: () => messagingPage("rules"),
  bucket: (name) => bucketPage(name),
  workgroup: (workgroup) => routeFor("athena", "queries", { workgroup, ...RUN }),
  database: (database) => openRoute("athena", "catalog", { database }),
  crawler: () => routeFor("athena", "crawlers", RUN),
  training_job: (name) => openRoute("sagemaker_env", "training_job", { name }),
  endpoint: () => routeFor("sagemaker_env", "endpoints", RUN),
  pipeline: (pipeline) => openRoute("sagemaker_env", "pipeline_run", { pipeline }),
  kb: (name) => kbPage(name),
  model: (name) => routeFor("bedrock_kb", "models", { q: name.replace(GEOGRAPHY, "") }),
  api: (name) => apiPage(name),
  domain: (target) => openRoute("opensearch", "indexes", { target }),
  vpc: (name) => vpcPage(name),
};

const APP_SERVICE: Record<string, { key: string; title: string }> = {
  lambda: { key: "lambda_functions", title: "Lambda" },
  states: { key: "stepfunctions", title: "Step Functions" },
  dynamodb: { key: "dynamodb", title: "DynamoDB" },
  sqs: { key: "messaging", title: "SQS" },
  sns: { key: "messaging", title: "SNS" },
  events: { key: "messaging", title: "EventBridge" },
  s3: { key: "s3", title: "S3" },
  athena: { key: "athena", title: "Athena" },
  glue: { key: "athena", title: "Glue" },
  sagemaker: { key: "sagemaker_env", title: "SageMaker" },
  bedrock: { key: "bedrock_kb", title: "Bedrock" },
  apigateway: { key: "apigateway", title: "API Gateway" },
  es: { key: "opensearch", title: "OpenSearch" },
  aoss: { key: "opensearch", title: "OpenSearch" },
};

/** Where a callee with a name opens: its page here, else its console page; null when neither is known. */
export function calleeLink(callee: Callee, days: number): CalleeLink | null {
  if (!callee.name) return null;
  const onConsole = callee.console ? { href: callee.console, isConsole: true } : null;
  if (callee.elsewhere) return onConsole;
  if (callee.kind === "state_machine") return { href: machinePage(callee.name, "", days), isConsole: false };
  const page = PAGE_OF_KIND[callee.kind];
  return page ? { href: page(callee.name), isConsole: false } : onConsole;
}

/** The service's own page, for a call that names nothing or picks its target at run time; null when it has none. */
export function serviceLink(callee: Callee): { href: string; title: string } | null {
  const service = callee.name ? undefined : APP_SERVICE[callee.service];
  return service ? { href: `#/${service.key}`, title: service.title } : null;
}

/** The execution a startExecution step started, on its state machine's Executions tab; null for anything else. */
export function startedExecutionRoute(callee: Callee, days: number): string | null {
  if (!callee.execution || !callee.name || callee.elsewhere) return null;
  const isExpress = callee.execution.includes(":express:");
  const execution = isExpress ? callee.execution : (callee.execution.split(":").at(-1) ?? "");
  return executionRoute(callee.name, execution, days);
}
