/**
 * An address pasted into a search box, as plain data: the service, name and region a `s3://` path, an ARN or an AWS
 * console link points at. Every search box reads it here, since none of the names it searches holds a whole ARN.
 */

import { isArn, readArn } from "./arn";
import { regionIn } from "./regions";

/** What a pasted address points at: the service, the name (or ID) to search for, and its region ('' when unsaid). */
export interface Pasted {
  service: string;
  name: string;
  region: string;
}

/** Kinds no search box lists, so their ARNs are looked for as text. */
const NOT_SEARCHED = new Set(["rule", "bus", "model", "database", "crawler"]);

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
  const thing = readArn(text);
  if (!thing || NOT_SEARCHED.has(thing.kind)) return null;
  return { service: thing.service, name: thing.name, region: thing.region };
}

function fromConsole(text: string): Pasted | null {
  const url = new URL(text);
  if (url.pathname.startsWith("/gluestudio/")) return fromGlueConsole(text);
  if (url.pathname.startsWith("/rds/")) return fromRdsConsole(text);
  if (url.pathname.startsWith("/redshiftv2/")) return fromRedshiftConsole(text);
  if (url.pathname.startsWith("/iam/")) return fromIamConsole(text);
  if (url.pathname.startsWith("/ecs/")) return fromEcsConsole(text);
  const found = CONSOLE_SERVICES.find(([pattern]) => pattern.test(url.pathname));
  if (!found) return null;
  const route = found[1] === "s3" ? url.pathname : url.hash.replace(/^#/, "");
  const named = route.match(/(?:functions|tables|statemachines|queues|topics|buckets|object)\/([^/?#]+)/i);
  const fromQuery = url.searchParams.get("name") ?? url.searchParams.get("bucket") ?? "";
  const region = found[1] === "s3" ? "" : (regionIn(text) ?? "");
  return { service: found[1], name: decodeURIComponent(named?.[1] ?? fromQuery), region };
}

/** A Glue Studio link's job: `#/editor/job/orders-daily-etl/runs`, or a run's `#/job/orders-daily-etl/run/jr_...`. */
function fromGlueConsole(text: string): Pasted {
  const name = new URL(text).hash.match(/\/job\/([^/?]+)/)?.[1] ?? "";
  return { service: "glue", name: decodeURIComponent(name), region: regionIn(text) ?? "" };
}

/** An RDS console link's database: `#database:id=orders-db;is-cluster=false`. */
function fromRdsConsole(text: string): Pasted {
  const name = new URL(text).hash.match(/[:;]id=([^;&]+)/)?.[1] ?? "";
  return { service: "rds", name: decodeURIComponent(name), region: regionIn(text) ?? "" };
}

/** A Redshift console link's cluster (`#cluster-details?cluster=orders-dw`) or Serverless workgroup (`?workgroup=`). */
function fromRedshiftConsole(text: string): Pasted {
  const name = new URL(text).hash.match(/[?&](?:cluster|workgroup)=([^&]+)/)?.[1] ?? "";
  return { service: "redshift", name: decodeURIComponent(name), region: regionIn(text) ?? "" };
}

/** An IAM console link's role: `#/roles/details/orders-etl?section=permissions`. IAM has no region. */
function fromIamConsole(text: string): Pasted {
  const name = new URL(text).hash.match(/\/roles\/(?:details\/)?([^/?]+)/)?.[1] ?? "";
  return { service: "iam", name: decodeURIComponent(name), region: "" };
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
  if (isArn(address)) return fromArn(address);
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
