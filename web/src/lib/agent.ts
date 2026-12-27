/**
 * The Agent page's pure side: what it keeps of a question while the agent works (its words, its plan and each tool
 * call, merged as the steps arrive), the trail an answer shows of that work (its thoughts kept from when it was
 * watched), a call as written cut into coloured parts, how each AWS service an agent's call reads is shown, the refs an
 * answer's [n] markers name, and the numbers under an answer in words.
 */

import type { AgentCall, AgentCase, AgentNumbers, AgentStep, AgentTurn, PlanStep } from "../api/agent";

/** The agent page's place in the address, #/agent: not a catalog service, so the page names it itself. */
export const AGENT_PAGE = "agent";

/** A piece of the agent's work, in the order it happened: its words, or a tool call (kept up to date by its key). */
export type WorkItem = { kind: "thinking"; text: string } | { kind: "call"; call: AgentCall };

/** A question while the agent works on it. */
export interface Work {
  question: string;
  items: WorkItem[];
  plan: PlanStep[];
  /** What an investigation has found so far, null until it says. */
  found: AgentCase | null;
}

export function startWork(question: string): Work {
  return { question, items: [], plan: [], found: null };
}

/** The work with one more step taken in: a call's later steps replace its line, in place. */
export function applyStep(work: Work, step: AgentStep): Work {
  if (step.kind === "plan") return { ...work, plan: step.plan ?? [] };
  if (step.kind === "case") return { ...work, found: step.case ?? work.found };
  if (step.kind === "thinking") {
    if (!step.text) return work;
    return { ...work, items: [...work.items, { kind: "thinking", text: step.text }] };
  }
  const call = step.call;
  if (!call) return work;
  const at = work.items.findIndex((item) => item.kind === "call" && item.call.key === call.key);
  if (at < 0) return { ...work, items: [...work.items, { kind: "call", call }] };
  const items = [...work.items];
  items[at] = { kind: "call", call };
  return { ...work, items };
}

/** The calls in a piece of work, in order. */
export function workCalls(work: Work): AgentCall[] {
  return work.items.flatMap((item) => (item.kind === "call" ? [item.call] : []));
}

/** A line drawing a service without an architecture icon is badged with, on its AWS category's colour. */
export type ServiceDrawing =
  "" | "logs" | "chart" | "key" | "chip" | "network" | "plug" | "lock" | "box" | "stack" | "build";

/**
 * How an AWS service shows: its name, and its architecture icon in static/icons/ ('' for a drawn badge: its `drawing`
 * on its AWS category's `colour`, as AWS's own icons are coloured, else its first letters on grey).
 */
export interface ServiceLook {
  title: string;
  icon: string;
  letters: string;
  drawing: ServiceDrawing;
  colour: string;
}

const COMPUTE = "#ED7100";
const MANAGEMENT = "#E7157B";
const SECURITY = "#DD344C";
const NETWORKING = "#8C4FFF";
const DEVELOPER = "#C925D1";
const NOT_AWS = "#5B6B8A";

function iconed(title: string, icon: string, letters: string): ServiceLook {
  return { title, icon, letters, drawing: "", colour: "" };
}

function drawn(title: string, drawing: ServiceDrawing, colour: string, letters: string): ServiceLook {
  return { title, icon: "", letters, drawing, colour };
}

const LOOKS: Record<string, ServiceLook> = {
  lambda: iconed("AWS Lambda", "lambda", "λ"),
  logs: drawn("CloudWatch Logs", "logs", MANAGEMENT, "LG"),
  cloudwatch: drawn("Amazon CloudWatch", "chart", MANAGEMENT, "CW"),
  ec2: drawn("Amazon EC2", "chip", COMPUTE, "EC"),
  elasticloadbalancing: drawn("Elastic Load Balancing", "network", NETWORKING, "EL"),
  sts: drawn("AWS STS", "key", SECURITY, "ST"),
  iam: drawn("AWS IAM", "key", SECURITY, "IM"),
  s3: iconed("Amazon S3", "s3", "S3"),
  "s3-object-lambda": iconed("S3 Object Lambda", "s3", "S3"),
  s3control: iconed("Amazon S3", "s3", "S3"),
  bedrock: iconed("Amazon Bedrock", "bedrock", "BR"),
  "bedrock-runtime": iconed("Amazon Bedrock", "bedrock", "BR"),
  "bedrock-agent": iconed("Amazon Bedrock", "bedrock", "BR"),
  "bedrock-agent-runtime": iconed("Amazon Bedrock", "bedrock", "BR"),
  states: iconed("AWS Step Functions", "stepfunctions", "SF"),
  apigateway: iconed("Amazon API Gateway", "apigateway", "AG"),
  sqs: iconed("Amazon SQS", "messaging", "SQ"),
  sns: iconed("Amazon SNS", "messaging", "SN"),
  events: iconed("Amazon EventBridge", "messaging", "EB"),
  dynamodb: iconed("Amazon DynamoDB", "dynamodb", "DB"),
  es: iconed("Amazon OpenSearch", "opensearch", "OS"),
  aoss: iconed("OpenSearch Serverless", "opensearch", "OS"),
  sagemaker: iconed("Amazon SageMaker", "sagemaker", "SM"),
  athena: iconed("Amazon Athena", "athena", "AT"),
  glue: iconed("AWS Glue", "glue", "GL"),
  ecs: iconed("Amazon ECS", "ecs", "EC"),
  "ecs-tasks": iconed("Amazon ECS", "ecs", "EC"),
  ecr: drawn("Amazon ECR", "box", COMPUTE, "ER"),
  kms: drawn("AWS KMS", "lock", SECURITY, "KM"),
  secretsmanager: drawn("AWS Secrets Manager", "lock", SECURITY, "SE"),
  cloudformation: drawn("AWS CloudFormation", "stack", MANAGEMENT, "CF"),
  xray: drawn("AWS X-Ray", "chart", MANAGEMENT, "XR"),
  codebuild: drawn("AWS CodeBuild", "build", DEVELOPER, "CB"),
  codepipeline: drawn("AWS CodePipeline", "build", DEVELOPER, "CP"),
  "execute-api": iconed("Amazon API Gateway", "apigateway", "AG"),
  mcp: drawn("An MCP server (not AWS)", "plug", NOT_AWS, "MCP"),
};
const LETTERS = 2;

/** How a service an agent's call reads shows: a known one by its icon, any other by its name's first letters. */
export function serviceLook(code: string): ServiceLook {
  const known = LOOKS[code];
  if (known) return known;
  const letters = code
    .replace(/[^a-z0-9]/gi, "")
    .slice(0, LETTERS)
    .toUpperCase();
  return { title: code, icon: "", letters, drawing: "", colour: "" };
}

/** Services, each once by how it shows: Bedrock's four clients are one Bedrock. */
export function distinctServices(codes: string[]): string[] {
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const code of codes) {
    const look = serviceLook(code);
    const key = look.icon || look.drawing || look.title;
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(code);
  }
  return kept;
}

/** The refs a marker names: '[2]' -> [2], '[2, 5]' -> [2, 5], '[3][4]' -> [3, 4]. */
export function markRefs(text: string): number[] {
  return [...text.matchAll(/\d+/g)].map((match) => Number(match[0]));
}

/** Every call the conversation made, by its ref, so a marker in any answer finds the call it cites. */
export function callsByRef(turns: AgentTurn[], extra: AgentCall[] = []): Map<number, AgentCall> {
  const found = new Map<number, AgentCall>();
  for (const call of [...turns.flatMap((turn) => turn.calls), ...extra]) {
    if (call.ref) found.set(call.ref, call);
  }
  return found;
}

/** The id a call's line has on the page, which a citation scrolls to. */
export function refAnchor(ref: number): string {
  return `aa-ag-ref-${ref}`;
}

/** How far the plan has got: done of all, and the step being worked on ('' when none is). */
export function planProgress(plan: PlanStep[]): { done: number; total: number; now: string } {
  const done = plan.filter((step) => step.status === "completed").length;
  const now = plan.find((step) => step.status === "in_progress")?.text ?? "";
  return { done, total: plan.length, now };
}

function count(amount: number, word: string): string {
  return `${amount.toLocaleString("en-US")} ${word}${amount === 1 ? "" : "s"}`;
}

const CENT = 0.01;
const SECONDS_PER_MINUTE = 60;

/** '$0.0042', '<$0.01' or '$1.20': an estimated amount. */
export function money(amount: number): string {
  if (amount === 0) return "$0";
  if (amount < CENT / 10) return "<$0.001";
  if (amount < 1) return `$${amount.toFixed(amount < CENT ? 4 : 3)}`;
  return `$${amount.toFixed(2)}`;
}

/** '4.2s' or '1m 05s'. */
export function seconds(amount: number): string {
  if (amount < SECONDS_PER_MINUTE) return `${amount.toFixed(1)}s`;
  const minutes = Math.floor(amount / SECONDS_PER_MINUTE);
  return `${minutes}m ${String(Math.round(amount % SECONDS_PER_MINUTE)).padStart(2, "0")}s`;
}

/** One part of the line under an answer ('4 tool calls'), toned when it's about something that went wrong. */
export interface NumberPart {
  text: string;
  tone: "" | "warn" | "bad";
}

/** The numbers under an answer, as one line's parts: tool calls, AWS reads, tokens, cost and time. */
export function numbersLine(numbers: AgentNumbers): NumberPart[] {
  const calls = count(numbers.calls, "tool call");
  const reads = count(numbers.aws_reads, "AWS read");
  return [
    { text: numbers.failed ? `${calls} (${numbers.failed} failed)` : calls, tone: numbers.failed ? "warn" : "" },
    { text: numbers.blocked ? `${reads} (${numbers.blocked} refused)` : reads, tone: numbers.blocked ? "bad" : "" },
    { text: count(numbers.tokens, "token"), tone: "" },
    { text: numbers.cost === null ? "model cost unknown" : `≈ ${money(numbers.cost)} for the model`, tone: "" },
    { text: seconds(numbers.seconds), tone: "" },
  ];
}

/**
 * What the folded trail of an answer says: 'Worked for 4.2s · 3 tool calls', with how many failed or weren't run,
 * or 'Answered in 4.2s without a tool call'.
 */
export function workedLine(calls: AgentCall[], took: number): string {
  if (!calls.length) return `Answered in ${seconds(took)} without a tool call`;
  const failed = calls.filter((call) => call.state === "err").length;
  const skipped = calls.filter((call) => call.state === "off").length;
  const parts = [`Worked for ${seconds(took)}`, count(calls.length, "tool call")];
  if (failed) parts.push(`${failed} failed`);
  if (skipped) parts.push(`${skipped} not run`);
  return parts.join(" · ");
}

/** The services some calls read, each once by how it shows. */
export function servicesOf(calls: AgentCall[]): string[] {
  return distinctServices(calls.flatMap((call) => call.services));
}

/**
 * An answer's work as its trail shows it, in the order it happened: the thoughts and calls watched while it worked
 * (`watched`, [] when the answer came from before the page was open), each call as the answer left it, then any call
 * the answer holds that wasn't watched.
 */
export function trailOf(calls: AgentCall[], watched: WorkItem[] = []): WorkItem[] {
  const final = new Map(calls.map((call) => [call.key, call]));
  const placed = new Set<string>();
  const items: WorkItem[] = [];
  for (const item of watched) {
    if (item.kind === "thinking") {
      items.push(item);
      continue;
    }
    const call = final.get(item.call.key);
    if (!call) continue;
    placed.add(call.key);
    items.push({ kind: "call", call });
  }
  for (const call of calls) {
    if (!placed.has(call.key)) items.push({ kind: "call", call });
  }
  return items;
}

/** What a part of a call as written is, for its colour: the names CodeMirror's `tok-*` classes give. */
export type CallPartKind = "" | "function" | "propertyName" | "string" | "number" | "bool" | "operator";

/** A piece of a call as written. */
export interface CallPart {
  text: string;
  kind: CallPartKind;
}

const CALL_TOKEN = new RegExp(
  [
    String.raw`('(?:[^'\\]|\\.)*'?|"(?:[^"\\]|\\.)*"?)`,
    String.raw`([A-Za-z_]\w*)(?=\s*\()`,
    String.raw`([A-Za-z_]\w*)(?=\s*=(?!=))`,
    String.raw`\b(True|False|None)\b`,
    String.raw`([A-Za-z_]\w*)`,
    String.raw`(-?\d+(?:\.\d+)?)`,
    String.raw`([()[\]{},=:])`,
  ].join("|"),
  "g",
);
const TOKEN_KINDS: CallPartKind[] = ["string", "function", "propertyName", "bool", "", "number", "operator"];

/** A tool call as written ("function_errors('etl', since='24h')") cut into parts to colour, the way Python reads it. */
export function callParts(call: string): CallPart[] {
  const parts: CallPart[] = [];
  let at = 0;
  for (const match of call.matchAll(CALL_TOKEN)) {
    const start = match.index ?? 0;
    if (start > at) parts.push({ text: call.slice(at, start), kind: "" });
    const group = match.slice(1).findIndex((value) => value !== undefined);
    parts.push({ text: match[0], kind: TOKEN_KINDS[group] ?? "" });
    at = start + match[0].length;
  }
  if (at < call.length) parts.push({ text: call.slice(at), kind: "" });
  return parts;
}

/** Whether a turn went wrong in a way the page should say first: the model or loop failed, or it stopped short. */
export function troubleOf(turn: AgentTurn): string {
  if (turn.error) return turn.error;
  if (turn.stopped === "stopped") return "Stopped: it answered with what it had read by then.";
  if (turn.stopped)
    return `It stopped at its budget (${turn.stopped.replace("_", " ")}): the answer leaves out what it didn't read.`;
  return "";
}

/**
 * Whether a turn is worth asking again as it was: it ended in an error (the model failed or said nothing, the loop
 * broke) rather than being stopped, cut at its budget or waiting on a choice, and it's the newest turn.
 */
export function canRetry(turn: AgentTurn, turns: AgentTurn[]): boolean {
  const isNewest = turns.at(-1) === turn;
  return isNewest && Boolean(turn.error) && turn.stopped !== "stopped" && !turn.waiting.length;
}

/** The services a question reads, by their short names: 'Lambda · CloudWatch Logs'. */
export function servicesWords(codes: string[]): string {
  return distinctServices(codes)
    .map((code) => serviceLook(code).title.replace(/^(AWS|Amazon) /, ""))
    .join(" · ");
}

/** What a page the agent designed sends when its height changes (agent/pages.py's PAGE_SIZER). */
export const PAGE_MESSAGE = "aws-analyzer-page-height";
/** The shortest and tallest a page's frame grows to, in pixels; a taller page scrolls inside it. */
export const PAGE_SHORTEST = 160;
export const PAGE_TALLEST = 2400;

/** The height a page's frame should take from a message it sent, or null when the message isn't one. */
export function pageHeight(data: unknown): number | null {
  if (typeof data !== "object" || data === null) return null;
  const message = data as { kind?: unknown; height?: unknown };
  if (message.kind !== PAGE_MESSAGE || typeof message.height !== "number" || !Number.isFinite(message.height)) {
    return null;
  }
  return Math.min(PAGE_TALLEST, Math.max(PAGE_SHORTEST, Math.ceil(message.height)));
}

/** The address a page the agent designed is served from, or downloaded from. */
export function pageAddress(id: string, download = false): string {
  const address = `api/agent/pages/${encodeURIComponent(id)}`;
  return download ? `${address}?download=1` : address;
}

/** An answer's key in the conversation: its thread and number. */
export function turnKey(turn: AgentTurn): string {
  return `${turn.thread}:${turn.number}`;
}

/** The answer a turn event brings: a later turn of the same number (a question resumed) takes its place. */
export function withTurn(turns: AgentTurn[], turn: AgentTurn): AgentTurn[] {
  const at = turns.findIndex((each) => each.number === turn.number && each.thread === turn.thread);
  if (at < 0) return [...turns, turn];
  const kept = [...turns];
  kept[at] = turn;
  return kept;
}
