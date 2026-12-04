/**
 * Searching one service's resources, as plain data: ranking names against what's typed, and reading a pasted
 * `s3://` path, ARN or console link as the service and name it points at.
 */

import type { Resource } from "../api/types";

export const MOST_SHOWN = 50;

const EXACT = 1000;
const STARTS = 500;
const WORD_STARTS = 300;
const CONTAINS = 200;
const IN_ORDER = 50;
const IN_DETAIL = 10;

/** True when every letter of `wanted` appears in `text` in the same order ('oet' in 'orders-etl'). */
function hasInOrder(text: string, wanted: string): boolean {
  let at = 0;
  for (const letter of text) {
    if (letter === wanted[at]) at++;
    if (at === wanted.length) return true;
  }
  return wanted.length === 0;
}

function startsAWord(name: string, wanted: string): boolean {
  return name.split(/[-_.:/ ]/).some((word) => word.startsWith(wanted));
}

/** How well a name matches one lowercase word: exact, then its start, a word's start, inside it, in order; else 0. */
export function nameScore(name: string, word: string): number {
  const lower = name.toLowerCase();
  if (lower === word) return EXACT;
  if (lower.startsWith(word)) return STARTS;
  if (startsAWord(lower, word)) return WORD_STARTS;
  if (lower.includes(word)) return CONTAINS;
  if (hasInOrder(lower, word)) return IN_ORDER;
  return 0;
}

/** A piece of a name, marked when it's one of the words typed. */
export interface NamePart {
  text: string;
  isMatch: boolean;
}

/** The first place a word typed appears in the name, or -1. */
function firstMatch(lower: string, words: string[], from: number): { at: number; length: number } {
  let best = { at: -1, length: 0 };
  for (const word of words) {
    const at = lower.indexOf(word, from);
    if (at >= 0 && (best.at < 0 || at < best.at)) best = { at, length: word.length };
  }
  return best;
}

/** A name cut where the words typed appear in it, so they can be highlighted: 'orders-etl', 'etl' -> orders-, [etl]. */
export function nameParts(name: string, query: string): NamePart[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const lower = name.toLowerCase();
  const parts: NamePart[] = [];
  let from = 0;
  while (from < name.length) {
    const match = firstMatch(lower, words, from);
    if (match.at < 0) break;
    if (match.at > from) parts.push({ text: name.slice(from, match.at), isMatch: false });
    parts.push({ text: name.slice(match.at, match.at + match.length), isMatch: true });
    from = match.at + match.length;
  }
  if (from < name.length) parts.push({ text: name.slice(from), isMatch: false });
  return parts;
}

/** How well a resource matches one word: 0 when it doesn't. */
function wordScore(resource: Resource, word: string): number {
  const score = nameScore(resource.name, word);
  if (score) return score;
  return `${resource.kind} ${resource.detail}`.toLowerCase().includes(word) ? IN_DETAIL : 0;
}

/** How well a resource matches every word typed: 0 when one of them doesn't match. */
export function matchScore(resource: Resource, query: string): number {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  let total = 0;
  for (const word of words) {
    const score = wordScore(resource, word);
    if (score === 0) return 0;
    total += score;
  }
  return total;
}

/**
 * The resources that match, best first, then by name, at most `most`; with nothing typed, all of them in order.
 */
export function rankResources(resources: Resource[], query: string, most = MOST_SHOWN): Resource[] {
  if (!query.trim()) return resources.slice(0, most);
  const scored = resources
    .map((resource) => ({ resource, score: matchScore(resource, query) }))
    .filter((each) => each.score > 0);
  scored.sort((a, b) => b.score - a.score || a.resource.name.localeCompare(b.resource.name));
  return scored.slice(0, most).map((each) => each.resource);
}

/** What a pasted address points at: the service and the name to search for. */
export interface Pasted {
  service: string;
  name: string;
}

const ARN_SERVICES: Record<string, string> = {
  lambda: "lambda_functions",
  s3: "s3",
  dynamodb: "dynamodb",
  states: "stepfunctions",
  apigateway: "apigateway",
  "execute-api": "apigateway",
  sqs: "messaging",
  sns: "messaging",
  ec2: "vpc",
};

const CONSOLE_SERVICES: [RegExp, string][] = [
  [/\/lambda\//, "lambda_functions"],
  [/\/s3\//, "s3"],
  [/\/dynamodbv2\//, "dynamodb"],
  [/\/states\//, "stepfunctions"],
  [/\/apigateway\//, "apigateway"],
  [/\/sqs\//, "messaging"],
  [/\/sns\//, "messaging"],
  [/\/vpcconsole\//, "vpc"],
];

function lastPart(text: string): string {
  return text.split(/[:/]/).filter(Boolean).pop() ?? "";
}

function fromArn(text: string): Pasted | null {
  const [, , service = "", , , ...rest] = text.split(":");
  const key = ARN_SERVICES[service];
  if (!key) return null;
  const resource = rest.join(":");
  const name = key === "lambda_functions" ? (resource.split(":")[1] ?? "") : lastPart(resource);
  return { service: key, name };
}

function fromConsole(text: string): Pasted | null {
  const url = new URL(text);
  const found = CONSOLE_SERVICES.find(([pattern]) => pattern.test(url.pathname));
  if (!found) return null;
  const route = url.hash.replace(/^#/, "");
  const vpcId = route.match(/\b(vpc-[0-9a-f]+)\b/);
  if (found[1] === "vpc") return { service: "vpc", name: vpcId?.[1] ?? "" };
  const named = route.match(/(?:functions|tables|statemachines|queues|topics|buckets)\/([^/?#]+)/i);
  const fromQuery = url.searchParams.get("name") ?? url.searchParams.get("bucket") ?? "";
  return { service: found[1], name: decodeURIComponent(named?.[1] ?? fromQuery) };
}

/** The service and name a pasted `s3://` path, ARN or AWS console link points at, else null. */
export function readPasted(text: string): Pasted | null {
  const trimmed = text.trim();
  if (trimmed.startsWith("s3://")) return { service: "s3", name: trimmed.slice(5).split("/")[0] ?? "" };
  if (trimmed.startsWith("arn:aws")) return fromArn(trimmed);
  if (!/^https:\/\/[^/]*console\.aws\.amazon\.com\//.test(trimmed)) return null;
  try {
    return fromConsole(trimmed);
  } catch {
    return null;
  }
}

/** What the search box takes, a phrase each, for its placeholder to type in turn: names, then what can be pasted
 * (an `s3://` path for S3, an ARN for the rest, a console link). */
export function searchHints(serviceKey: string, what: string): string[] {
  const pasted = serviceKey === "s3" ? "Paste an s3:// path…" : "Paste an ARN…";
  return [`Search ${what} by name…`, pasted, "Paste a console link…"];
}
