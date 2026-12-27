/**
 * Where what a state machine calls opens: a Lambda function, DynamoDB table, SQS queue, S3 bucket, knowledge base ...
 * on its page in this app (lib/links.ts), a thing the app has no page for (a Glue workflow, a secret) or in another region
 * on its AWS console page, and a call whose target is chosen at run time on its service's page.
 */

import type { Callee } from "../api/stepfunctions";
import { isArn, withoutQualifier } from "./arn";
import type { DayWindow } from "./dayWindow";
import { executionOfArn, executionPage } from "./executionPage";
import { thingPage } from "./links";
import { machinePage } from "./machinePage";
import { functionPage } from "./pages";

export interface CalleeLink {
  href: string;
  /** Whether it leaves the app, for the AWS console. */
  isConsole: boolean;
}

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

/** Whether it's a Lambda function in another region of this account, whose page reads it there by its ARN. */
function isFunctionInAnotherRegion(callee: Callee): boolean {
  const isElsewhere = Boolean(callee.region) && callee.elsewhere === callee.region;
  return isElsewhere && callee.kind === "function" && isArn(callee.reference);
}

/** Where a callee with a name opens: its page here, else its console page; null when neither is known. */
export function calleeLink(callee: Callee, days: DayWindow): CalleeLink | null {
  if (!callee.name) return null;
  const onConsole = callee.console ? { href: callee.console, isConsole: true } : null;
  if (isFunctionInAnotherRegion(callee)) {
    return { href: functionPage(withoutQualifier(callee.reference)), isConsole: false };
  }
  if (callee.elsewhere) return onConsole;
  if (callee.kind === "state_machine") return { href: machinePage(callee.name, "", days), isConsole: false };
  const kind = callee.service === "glue" && callee.kind === "job" ? "glue_job" : callee.kind;
  const href = thingPage(kind, callee.name);
  return href ? { href, isConsole: false } : onConsole;
}

/** The service's own page, for a call that names nothing or picks its target at run time; null when it has none. */
export function serviceLink(callee: Callee): { href: string; title: string } | null {
  const service = callee.name ? undefined : APP_SERVICE[callee.service];
  return service ? { href: `#/${service.key}`, title: service.title } : null;
}

/** The execution a startExecution step started, on its own page; null for anything else. */
export function startedExecutionRoute(callee: Callee, days: DayWindow): string | null {
  if (!callee.execution || !callee.name || callee.elsewhere) return null;
  return executionPage(callee.name, executionOfArn(callee.execution), "", days);
}
