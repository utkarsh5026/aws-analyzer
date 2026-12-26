/**
 * What an ARN names, as plain data: the one place that reads them, for a pasted address (lib/pasted.ts) and for the
 * links between things (lib/links.ts). A new kind of thing adds its shape here and its page in lib/links.ts.
 */

/** The thing an ARN names. */
export interface ArnThing {
  /** The app's service that shows it: 'lambda_functions', 'messaging'. */
  service: string;
  /** 'function', 'table', 'queue' ... as lib/links.ts opens it; '' for one with no page of its own. */
  kind: string;
  name: string;
  /** '' for one whose ARN leaves it out (an S3 bucket). */
  region: string;
  account: string;
}

interface ArnShape {
  service: string;
  kind: string;
  /** Finds the name in what follows the ARN's account: its first group, or its first two joined by a dot. */
  names: RegExp;
}

const ARN = /^arn:aws[a-z-]*:/;
const WILDCARD = /[*?]/;
const UNQUALIFIED_PARTS = 7;

/** By the ARN's service; the first shape that fits is the one. */
const ARN_SHAPES: Record<string, ArnShape[]> = {
  lambda: [{ service: "lambda_functions", kind: "function", names: /^function:([^:]+)/ }],
  s3: [{ service: "s3", kind: "bucket", names: /^([^:/]+)(?:\/|$)/ }],
  dynamodb: [{ service: "dynamodb", kind: "table", names: /^table\/([^/]+)/ }],
  states: [{ service: "stepfunctions", kind: "state_machine", names: /^(?:stateMachine|execution|express):([^:]+)/ }],
  apigateway: [{ service: "apigateway", kind: "api", names: /^\/(?:restapis|apis)\/([^/]+)/ }],
  "execute-api": [{ service: "apigateway", kind: "api", names: /^([^/]+)/ }],
  sqs: [{ service: "messaging", kind: "queue", names: /^([^:/]+)/ }],
  sns: [{ service: "messaging", kind: "topic", names: /^([^:/]+)/ }],
  events: [
    { service: "messaging", kind: "rule", names: /^rule\/(.+)$/ },
    { service: "messaging", kind: "bus", names: /^event-bus\/(.+)$/ },
  ],
  bedrock: [
    { service: "bedrock_kb", kind: "kb", names: /^knowledge-base\/([^/]+)/ },
    { service: "bedrock_kb", kind: "model", names: /^(?:foundation-model|inference-profile)\/([^/]+)/ },
  ],
  es: [{ service: "opensearch", kind: "store", names: /^domain\/([^/]+)/ }],
  aoss: [{ service: "opensearch", kind: "store", names: /^collection\/([^/]+)/ }],
  logs: [{ service: "cloudwatch_logs", kind: "log_group", names: /^log-group:([^:]+)/ }],
  ecs: [{ service: "ecs", kind: "ecs_service", names: /^service\/(.+)/ }],
  glue: [
    { service: "glue", kind: "glue_job", names: /^job\/([^/]+)/ },
    { service: "athena", kind: "glue_table", names: /^table\/([^/]+)\/([^/]+)/ },
    { service: "athena", kind: "database", names: /^database\/([^/]+)/ },
    { service: "athena", kind: "crawler", names: /^crawler\/([^/]+)/ },
  ],
  rds: [
    { service: "rds", kind: "rds_instance", names: /^db:([^/]+)/ },
    { service: "rds", kind: "rds_cluster", names: /^cluster:([^/]+)/ },
  ],
  redshift: [{ service: "redshift", kind: "redshift_cluster", names: /^cluster:([^/]+)/ }],
  "redshift-serverless": [{ service: "redshift", kind: "redshift_workgroup", names: /^workgroup\/([^/]+)/ }],
  sagemaker: [
    { service: "sagemaker_env", kind: "training_job", names: /^training-job\/([^/]+)/ },
    { service: "sagemaker_env", kind: "endpoint", names: /^endpoint\/([^/]+)/ },
    { service: "sagemaker_env", kind: "pipeline", names: /^pipeline\/([^/]+)/ },
    { service: "sagemaker_env", kind: "", names: /^[a-z-]+\/([^/]+)/ },
  ],
  iam: [{ service: "iam", kind: "role", names: /^role\/(?:.*\/)?([^/]+)$/ }],
  sts: [{ service: "iam", kind: "role", names: /^assumed-role\/([^/]+)/ }],
  ec2: [{ service: "vpc", kind: "vpc", names: /^vpc\/([^/]+)/ }],
};

export function isArn(text: string): boolean {
  return ARN.test(text);
}

/** What an ARN names; null for a service or a kind the app doesn't show, and for one that covers many (a `*`). */
export function readArn(arn: string): ArnThing | null {
  if (!isArn(arn)) return null;
  const [, , arnService = "", region = "", account = "", ...rest] = arn.split(":");
  const resource = rest.join(":");
  for (const { service, kind, names } of ARN_SHAPES[arnService] ?? []) {
    const name = resource.match(names)?.slice(1).join(".");
    if (name) return WILDCARD.test(name) ? null : { service, kind, name, region, account };
  }
  return null;
}

/** A function's ARN without its version or alias, which is how the app names a function in another region. */
export function withoutQualifier(functionArn: string): string {
  return functionArn.split(":").slice(0, UNQUALIFIED_PARTS).join(":");
}
