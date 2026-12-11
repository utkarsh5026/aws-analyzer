/**
 * A Step Functions state machine's page as the server sends it (GET /api/stepfunctions/machines/<machine>?days=,
 * server/sfn_pages.py): the verdict, the strip's numbers, executions a day, the graph laid out the way the console
 * draws it, each state as its panel shows it, the newest executions, what to fix and what it costs; and what colours
 * the graph (GET .../marks?by=failures|timings|execution).
 */

import type { PageFinding } from "./errors";

export interface PageMachine {
  name: string;
  arn: string;
  /** 'STANDARD' or 'EXPRESS'. */
  type: string;
  status: string;
  region: string;
  created: string | null;
  description: string;
  role: string;
  /** 'OFF', 'ERROR', 'FATAL' or 'ALL'. */
  log_level: string;
  tracing: boolean;
  start_at: string;
  states: number;
  functions: string[];
  /** The state machines its tasks start, by name. */
  children: string[];
  /** Whether its executions can be read: a Standard workflow's history, or an Express workflow's log group. */
  keeps_history: boolean;
}

export interface MachineVerdict {
  headline: string;
  detail: string;
  /** 'bad', 'warn', 'ok', or '' when nothing ran or nothing could be read. */
  tone: string;
}

export interface MachineNumbers {
  started: number;
  succeeded: number;
  failed: number;
  timed_out: number;
  aborted: number;
  throttled: number;
  unsuccessful: number;
  /** A share, 0 to 1. */
  failure_rate: number;
  average_ms: number | null;
}

export interface MachineDay {
  day: string;
  started: number;
  unsuccessful: number;
}

export interface FlowNode {
  name: string;
  type: string;
  does: string;
  layer: number;
  column: number;
  x: number;
  y: number;
  width: number;
  height: number;
  /** The states drawn inside it (a Map's or Parallel's). */
  inner: string[];
  ends: boolean;
  /** The Map or Parallel it's drawn in, '' at the top. */
  parent: string;
  depth: number;
  /** The console's line under its name: 'Lambda: Invoke', 'Choice state'. */
  kind: string;
  /** 'lambda', 'compute', 'database', 'messaging', 'storage', 'ml', 'analytics', 'security', 'management', 'service', or the flow's: 'choice', 'wait', 'pass', 'map', 'parallel', 'succeed', 'fail'. */
  icon: string;
  dividers: number[];
  branch: number;
}

export interface FlowEdge {
  source: string;
  target: string;
  /** 'next', 'choice', 'catch', 'loop' or 'end'. */
  kind: string;
  label: string;
  points: [number, number][];
  label_at: [number, number] | null;
}

export interface FlowLayout {
  nodes: FlowNode[];
  edges: FlowEdge[];
  start: string;
  width: number;
  height: number;
  /** The Start and End pills. */
  pills: FlowNode[];
}

export interface NextStep {
  target: string;
  /** A Choice rule, 'Default', a Catch's errors, or '' for its Next. */
  label: string;
  /** 'next', 'choice' or 'catch'. */
  kind: string;
}

export interface StateLine {
  name: string;
  type: string;
  kind: string;
  does: string;
  parent: string;
  depth: number;
  function: string;
  /** The ARN of the state machine it starts, '' when it starts none. */
  child: string;
  next: NextStep[];
  ends: boolean;
  retries: string[];
  catches: string[];
  timeout: number | null;
  heartbeat: number | null;
  comment: string;
  max_concurrency: number | null;
  distributed: boolean;
  /** How it and what it calls limit each other, each a sentence. */
  limits: string[];
  /** 'warn' when the definition risks something there, else ''. */
  tone: string;
  why: string;
  /** Its own Amazon States Language, pretty-printed. */
  source: string;
}

export interface PageExecution {
  name: string;
  arn: string;
  /** 'RUNNING', 'SUCCEEDED', 'FAILED', 'TIMED_OUT', 'ABORTED' or 'PENDING_REDRIVE'. */
  status: string;
  start: string | null;
  stop: string | null;
  seconds: number | null;
  error: string;
  cause: string;
  redrives: number;
}

export interface MachinePage {
  machine: PageMachine;
  days: number;
  read_at: string;
  verdict: MachineVerdict;
  numbers: MachineNumbers | null;
  daily: MachineDay[];
  graph: FlowLayout;
  states: StateLine[];
  recent: PageExecution[];
  /** 'history' or 'logs' (an Express workflow's log group), '' when they couldn't be read. */
  recent_from: string;
  recent_note: string;
  findings: PageFinding[];
  passing: string[];
  monthly: number | null;
  transitions: number;
  cost_note: string;
  definition: string;
  notes: string[];
  errors: Record<string, string>;
}

export interface PageStep {
  state: string;
  error: string;
  cause: string;
  function: string;
  request_id: string;
}

export interface PageSegment {
  /** Fractions of the whole execution, 0 to 1. */
  start: number;
  width: number;
  /** 'ok', 'failed', 'retry', 'wait', 'running', 'sdk' or 'choice'. */
  kind: string;
  label: string;
}

export interface PageStepRow {
  name: string;
  depth: number;
  type: string;
  does: string;
  segments: PageSegment[];
  count: number;
  failed: number;
}

export interface PageGroup {
  state: string;
  error: string;
  cause: string;
  count: number;
  newest: string;
  function: string;
  request_id: string;
}

export interface PageTiming {
  name: string;
  depth: number;
  runs: number;
  median: number | null;
  longest: number | null;
  share: number | null;
  tries: number | null;
  retry_error: string;
}

/** What a colouring marks a state: 'ok', 'failed', 'running', 'skip', a failure heat 'h1'..'h3' or a time heat 't1'..'t3'. */
export type StateMark = "ok" | "failed" | "running" | "skip" | "h1" | "h2" | "h3" | "t1" | "t2" | "t3";

export interface PageMarks {
  /** 'failures', 'timings' or 'execution'. */
  by: string;
  legend: string;
  states: Record<string, StateMark>;
  notes: Record<string, string>;
  /** The arrows the execution went along, each [source, target]. */
  taken: [string, string][];
  message: string;
  execution: PageExecution | null;
  failed_step: PageStep | null;
  steps: PageStepRow[];
  seconds: number;
  groups: PageGroup[];
  timings: PageTiming[];
  read: number;
  truncated: boolean;
}
