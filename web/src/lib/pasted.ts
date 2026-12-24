/**
 * An address pasted into a search box, as plain data: the service, name and region a `s3://` path, an ARN or an AWS
 * console link points at. Every search box reads it here, since none of the names it searches holds a whole ARN.
 */

import { regionIn } from "./regions";

/** What a pasted address points at: the service, the name (or ID) to search for, and its region ('' when unsaid). */
export interface Pasted {
  service: string;
  name: string;
  region: string;
}

interface ArnShape {
  service: string;
  /** Finds the name in what follows the ARN's account: its first group, or its first two joined by a dot. */
  names: RegExp;
}

const ARN_SHAPES: Record<string, ArnShape> = {
  lambda: { service: "lambda_functions", names: /^function:([^:]+)/ },
  s3: { service: "s3", names: /^([^:/]+)(?:\/|$)/ },
  dynamodb: { service: "dynamodb", names: /^table\/([^/]+)/ },
  states: { service: "stepfunctions", names: /^(?:stateMachine|execution|express):([^:]+)/ },
  apigateway: { service: "apigateway", names: /^\/(?:restapis|apis)\/([^/]+)/ },
  "execute-api": { service: "apigateway", names: /^([^/]+)/ },
  sqs: { service: "messaging", names: /^([^:/]+)/ },
  sns: { service: "messaging", names: /^([^:/]+)/ },
  bedrock: { service: "bedrock_kb", names: /^knowledge-base\/([^/]+)/ },
  es: { service: "opensearch", names: /^domain\/([^/]+)/ },
  aoss: { service: "opensearch", names: /^collection\/([^/]+)/ },
  logs: { service: "cloudwatch_logs", names: /^log-group:([^:]+)/ },
  ecs: { service: "ecs", names: /^service\/(.+)/ },
  glue: { service: "athena", names: /^table\/([^/]+)\/([^/]+)/ },
  sagemaker: { service: "sagemaker_env", names: /^[a-z-]+\/([^/]+)/ },
  ec2: { service: "vpc", names: /^vpc\/([^/]+)/ },
};

const CONSOLE_SERVICES: [RegExp, string][] = [
  [/\/lambda\//, "lambda_functions"],
  [/\/s3\//, "s3"],
  [/\/dynamodbv2\//, "dynamodb"],
  [/\/states\//, "stepfunctions"],
  [/\/apigateway\//, "apigateway"],
  [/\/sqs\//, "messaging"],
  [/\/sns\//, "messaging"],
];

/** The address without the spaces, quotes and comma copied along with it from JSON or code. */
export function withoutQuotes(text: string): string {
  return text.trim().replace(/^["'`]+|["'`,;]+$/g, "");
}

function fromArn(text: string): Pasted | null {
  const [, , arnService = "", region = "", , ...rest] = text.split(":");
  const shape = ARN_SHAPES[arnService];
  const found = shape && rest.join(":").match(shape.names);
  return found ? { service: shape.service, name: found.slice(1).join("."), region } : null;
}

function fromConsole(text: string): Pasted | null {
  const url = new URL(text);
  if (url.pathname.startsWith("/ecs/")) return fromEcsConsole(text);
  const found = CONSOLE_SERVICES.find(([pattern]) => pattern.test(url.pathname));
  if (!found) return null;
  const route = found[1] === "s3" ? url.pathname : url.hash.replace(/^#/, "");
  const named = route.match(/(?:functions|tables|statemachines|queues|topics|buckets|object)\/([^/?#]+)/i);
  const fromQuery = url.searchParams.get("name") ?? url.searchParams.get("bucket") ?? "";
  const region = found[1] === "s3" ? "" : (regionIn(text) ?? "");
  return { service: found[1], name: decodeURIComponent(named?.[1] ?? fromQuery), region };
}

/** An ECS console link's service as the pages name it: 'prod/checkout-api', or its cluster alone. */
function fromEcsConsole(text: string): Pasted {
  const [, cluster = "", service = ""] =
    new URL(text).pathname.match(/\/clusters\/([^/]+)(?:\/services\/([^/]+))?/) ?? [];
  const name = [cluster, service].filter(Boolean).map(decodeURIComponent).join("/");
  return { service: "ecs", name, region: regionIn(text) ?? "" };
}

function consolePrefix(address: string): string {
  try {
    return new URL(address).searchParams.get("prefix") ?? "";
  } catch {
    return "";
  }
}

/**
 * The file or folder a pasted `s3://` path, object ARN or S3 console link points at inside its bucket, as an `s3://`
 * path; '' for a bucket alone or anything else.
 */
export function s3Place(text: string): string {
  const address = withoutQuotes(text);
  const path = address.match(/^(?:s3:\/\/|arn:aws[a-z-]*:s3:::)([^/]+\/.+)$/)?.[1];
  if (path) return `s3://${path}`;
  const pasted = readPasted(address);
  if (pasted?.service !== "s3" || !pasted.name || !address.startsWith("https://")) return "";
  const prefix = consolePrefix(address);
  return prefix ? `s3://${pasted.name}/${prefix}` : "";
}

/** What a pasted `s3://` path, ARN or AWS console link points at, else null. */
export function readPasted(text: string): Pasted | null {
  const address = withoutQuotes(text);
  if (address.startsWith("s3://")) return { service: "s3", name: address.slice(5).split("/")[0] ?? "", region: "" };
  if (/^arn:aws[a-z-]*:/.test(address)) return fromArn(address);
  if (!/^https:\/\/[^/]*console\.aws\.amazon\.com\//.test(address)) return null;
  try {
    return fromConsole(address);
  } catch {
    return null;
  }
}

/** The words typed, lowercase; for a pasted address, the name it points at. */
export function typedWords(text: string): string[] {
  const words = readPasted(text)?.name || text;
  return words.toLowerCase().split(/\s+/).filter(Boolean);
}

/** One line of a service's list, as its search box sees it. */
export interface Searched {
  service: string;
  /** What an address can call it: its name, and its ID when it has one. */
  names: string[];
  /** Its region, when the list can hold several. */
  region?: string;
  /** Everything about it the words typed are looked for in. */
  text: string;
}

/**
 * Whether a line is the one a pasted address of its service points at, else whether it holds every word typed. Another
 * service's address is looked for by name: a queue's ARN finds the functions it calls.
 */
export function matchesTyped(line: Searched, typed: string): boolean {
  const pasted = readPasted(typed);
  if (pasted?.name && pasted.service === line.service) {
    const isItsRegion = !pasted.region || !line.region || pasted.region === line.region;
    return isItsRegion && line.names.includes(pasted.name);
  }
  const text = line.text.toLowerCase();
  return typedWords(typed).every((word) => text.includes(word));
}
