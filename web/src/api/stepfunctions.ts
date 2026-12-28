/**
 * A Step Functions state machine's page as the server sends it (GET /api/stepfunctions/machines/<machine>?days=,
 * server/sfn_pages.py): the verdict, the strip's numbers, executions a day, the graph laid out the way the console
 * draws it, each state as its panel shows it, the newest executions, what to fix and what it costs; and what colours
 * the graph (GET .../marks?by=failures|timings|execution).
 */

import type { NimAnswer } from "../lib/nimAnswers";
import type { PageFinding } from "./errors";
import type { RunInfo } from "./types";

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

/** One thing a state calls, by name, whatever its service (stepfunctions/analysis/callees.py). */
export interface Callee {
  /** 'dynamodb', 'lambda', 'states' ... */
  service: string;
  /** 'DynamoDB table', or the service's name when the call names nothing. */
  title: string;
  /** 'table', 'queue', 'function' ..., '' when only the service is known. */
  kind: string;
  /** What the call does: 'updateItem'. */
  action: string;
  /** '' when it's chosen at run time or not named. */
  name: string;
  reference: string;
  /** The expression that picks it at run time: '$.table'. */
  chosen_by: string;
  region: string;
  account: string;
  /** Another region than the state machine's, or 'account 1234...', '' when it's beside it. */
  elsewhere: string;
  /** Its AWS console page, '' for a kind without one. */
  console: string;
  /** The ARN of the execution a step started, '' for anything else. */
  execution: string;
}

/** One thing a state machine calls, once, with what its states do to it and which states. */
export interface MachineCallee {
  callee: Callee;
  actions: string[];
  states: string[];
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
  /** The lines it takes up in the page's `definition`, from 1; 0 when it isn't there. */
  first_line: number;
  last_line: number;
  calls: Callee[];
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
  until?: string | null;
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
  /** Its top level as a Mermaid flowchart, to paste into Markdown; '' when it couldn't be described. */
  mermaid: string;
  callees: MachineCallee[];
  notes: string[];
  errors: Record<string, string>;
  /** What Nim answers when asked; empty when nothing's wrong. */
  answers: NimAnswer[];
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
  /** What the timings say to change; empty for the other colourings. */
  findings: PageFinding[];
  read: number;
  truncated: boolean;
}

/** How many of the executions listed ended one way (GET /api/stepfunctions/executions/<machine>). */
export interface StatusCount {
  status: string;
  words: string;
  count: number;
}

/** A state machine's Executions tab (GET /api/stepfunctions/executions/<machine>?days=, server/sfn_executions.py). */
export interface ExecutionsTab {
  machine: { name: string; arn: string; type: string; keeps_history: boolean };
  days: number;
  until?: string | null;
  read_at: string;
  verdict: MachineVerdict;
  /** Worst first, only the outcomes seen. */
  counts: StatusCount[];
  total: number;
  unsuccessful: number;
  running: number;
  /** Seconds, of the executions that ended. */
  median: number | null;
  p95: number | null;
  longest: number | null;
  /** Newest first. */
  executions: PageExecution[];
  truncated: boolean;
  /** 'history', or 'logs' for an Express workflow. */
  source: string;
  note: string;
}

export interface StepAttempt {
  number: number;
  /** 'ok', 'failed', 'timed out' or 'running'. */
  outcome: string;
  /** Seconds after the execution started. */
  offset: number;
  seconds: number | null;
  error: string;
  cause: string;
  request_id: string;
}

export interface StepDetail {
  index: number;
  name: string;
  type: string;
  depth: number;
  /** 'ok', 'failed', 'running' or 'ended' (a Map or Parallel left). */
  status: string;
  offset: number;
  seconds: number | null;
  attempts: StepAttempt[];
  function: string;
  request_id: string;
  /** Pretty JSON when it is JSON, else the text as it came. */
  input: string;
  output: string;
  cut: boolean;
  error: string;
  cause: string;
  items: number | null;
  /** What it called, by the names the history recorded. */
  calls: Callee[];
  /** How to run its Lambda function again on its own; null when it called none. */
  again: RunAgain | null;
}

/** What a step's Lambda function is run again with (stepfunctions/analysis/run_again.py). */
export interface RunAgain {
  /** How the function's page is named: its ARN when it's in another region. */
  target: string;
  /** The alias or version the step called, '' for $LATEST. */
  qualifier: string;
  /** Why it can't be offered, '' when it can. */
  problem: string;
  note: string;
}

/** The event a step sent its Lambda function (GET /api/stepfunctions/step-event, server/sfn_step_event.py). */
export interface StepEvent {
  machine: string;
  execution: string;
  execution_arn: string;
  execution_start: string | null;
  step: number;
  state: string;
  function: string;
  qualifier: string;
  event: string;
  note: string;
  /** 'ok', 'failed', 'running', or 'sent' when the step didn't wait for the answer. */
  outcome: string;
  tries: number;
  error: string;
  seconds: number | null;
  execution_failed: boolean;
  was_caught: boolean;
  /** The command that carries the execution on from this step, '' when it can't be. */
  redrive: string;
}

export interface ExecutionCommand {
  label: string;
  about: string;
  command: string;
}

/** One execution inspected (GET /api/stepfunctions/execution?machine=&ref=, server/sfn_executions.py). */
export interface ExecutionView {
  machine: string;
  execution: PageExecution;
  read_at: string;
  verdict: MachineVerdict;
  steps_taken: number;
  retries: number;
  events: number;
  partial: boolean;
  marks: PageMarks;
  steps: StepDetail[];
  steps_left_out: number;
  input: { text: string; cut: boolean };
  output: { text: string; cut: boolean };
  findings: PageFinding[];
  commands: ExecutionCommand[];
  console: string;
  source: string;
  /** The Lambda run behind a failed Lambda step, as the Logs tab draws a run. */
  lambda_run: RunInfo | null;
  lambda_note: string;
  errors: Record<string, string>;
  /** Its state machine's flow, laid out; null when the definition couldn't be read. */
  graph: FlowLayout | null;
}

/** An input the Start tab can start from: `kind` is 'asked', 'failed', 'succeeded' or 'empty'. */
export interface StartingInput {
  label: string;
  kind: string;
  input: string;
  execution: string;
}

/** What the Start tab starts from (GET /api/stepfunctions/start/<machine>, server/sfn_start.py). */
export interface StartSetup {
  machine: string;
  arn: string;
  type: string;
  region: string;
  /** Whether its executions can be read once started. */
  keeps_history: boolean;
  inputs: StartingInput[];
  max_input_bytes: number;
  max_name_chars: number;
  notes: string[];
}

/** An execution just started; `was_running` when one with the same name and input already was, so none is new. */
export interface StartedExecution {
  arn: string;
  name: string;
  start: string;
  was_running: boolean;
}

/** One execution behind a kind of failure; `redrive` is the command that redrives it, '' when it can't be any more. */
export interface FailedExecution {
  name: string;
  arn: string;
  status: string;
  start: string | null;
  seconds: number | null;
  redrive: string;
}

/** A deploy or an update of the definition over the window; `suspect_of` is the case that began just after it. */
export interface ChangeMark {
  when: string;
  words: string;
  /** 'function' or 'definition'. */
  kind: string;
  name: string;
  suspect_of: string;
}

/** One kind of failure: where executions stopped and the error, when, what to do, and the executions behind it. */
export interface FailureCase {
  key: string;
  state: string;
  error: string;
  title: string;
  cause: string;
  count: number;
  /** Of the failures read, 0 to 1. */
  share: number;
  /** When each started, newest first. */
  times: string[];
  /** One failed in the last day. */
  is_recent: boolean;
  steps: string[];
  /** A Retry rule to paste, '' when none would help. */
  retry_rule: string;
  function: string;
  request_id: string;
  executions: FailedExecution[];
}

/** A state machine's Failures tab (GET /api/stepfunctions/failures/<machine>?days=). */
export interface FailuresTab {
  machine: string;
  days: number;
  until?: string | null;
  since: string;
  read_at: string;
  verdict: MachineVerdict;
  cases: FailureCase[];
  /** Executions that didn't succeed: CloudWatch's count, or the ones read when it counts fewer. */
  unsuccessful: number;
  /** Failed executions read, which the cases are made from. */
  failed: number;
  redrivable: number;
  truncated: boolean;
  /** Executions started, from CloudWatch; null when it couldn't be read. */
  started: number | null;
  daily: MachineDay[];
  changes: ChangeMark[];
  source: string;
  notes: string[];
  /** What Nim answers when asked; empty when nothing's wrong. */
  answers: NimAnswer[];
}

/** One try of a live step: when it began and ended (null: still going), and how its Lambda run was found. */
export interface LiveTry {
  number: number;
  offset: number;
  end: number | null;
  /** 'ok', 'failed', 'timed out', 'running', or 'stopped' for one cut off. */
  outcome: string;
  error: string;
  request_id: string;
  /** 'request' (its request ID), 'item' (its lines name what it was given), 'time' (when it started) or '' (none). */
  matched: string;
}

/** A state an execution entered, in seconds after it started (stepfunctions/analysis/live.py's LiveStep). */
export interface LiveStep {
  id: number;
  /** Its place in the execution's steps, as StepDetail's. */
  index: number;
  name: string;
  type: string;
  /** The id of the Map or Parallel it ran inside, 0 at the top. */
  parent: number;
  /** Which of its Map's items, from 0. */
  iteration: number | null;
  branch: number;
  /** What its item is, from its input ('image-07.png'). */
  label: string;
  offset: number;
  end: number | null;
  /** 'ok', 'failed', 'running', or 'stopped' when what's around it ended first. */
  status: string;
  function: string;
  /** What a step that isn't Lambda's asked for ('DynamoDB updateItem stock'). */
  calls: string;
  items: number | null;
  error: string;
  cause: string;
  tries: LiveTry[];
}

/** A state of the definition, for drawing one not reached yet. */
export interface PlannedState {
  name: string;
  type: string;
  icon: string;
  does: string;
  /** Where it goes when nothing sends it elsewhere; '' at an end or a Choice. */
  next: string;
  /** The first state of each branch, or of a Map's items. */
  inside: string[];
  distributed: boolean;
  /** The median seconds its runs take, null when too few were read. */
  usual: number | null;
}

/** An execution as it stands: what the live stream stepfunctions/execution sends (server/sfn_live.py). */
export interface LiveExecution {
  machine: string;
  execution: PageExecution;
  console: string;
  read_at: string;
  logs_read_at: string | null;
  steps: LiveStep[];
  steps_left_out: number;
  states: PlannedState[];
  start_at: string;
  usual_seconds: number | null;
  usual_from: number;
  /** Functions whose logs are missing or cut, and why. */
  notes: Record<string, string>;
  functions_left_out: number;
  /** Nothing more is coming. */
  settled: boolean;
  verdict: MachineVerdict | null;
  /** The command that redrives it, once it has failed. */
  redrive: string;
  lines_left_out: number;
  /** The Lambda run behind each try, by '<step id>.<try>'. */
  runs: Record<string, RunInfo>;
}

/** How a state ran in one execution: its runs, how long in all, its retries, its error, and whether one never ended. */
export interface StateRuns {
  count: number;
  seconds: number;
  retries: number;
  error: string;
  unfinished: boolean;
}

/** One state in two executions, and how they differ. */
export interface ComparedStep {
  state: string;
  depth: number;
  this: StateRuns | null;
  other: StateRuns | null;
  /** 'failed', 'unfinished', 'stopped_there', 'retried', 'slower', 'faster', 'not_reached', 'only_here', ... */
  kind: string;
  words: string;
}

/** An input field that differs between two executions, its values shown short. */
export interface InputDifference {
  path: string;
  kind: "missing" | "extra" | "empty" | "type";
  this: string;
  other: string;
}

/** One execution beside another (GET /api/stepfunctions/compare, server/sfn_compare.py). */
export interface ExecutionComparison {
  this: PageExecution;
  /** Null when nothing succeeded to put beside it, which the verdict says. */
  other: PageExecution | null;
  read_at: string;
  verdict: MachineVerdict;
  others: PageExecution[];
  partial: boolean;
  steps: ComparedStep[];
  inputs: InputDifference[];
  findings: PageFinding[];
}

/** A state machine's definition for the code editor (GET /api/stepfunctions/definition/<machine>). */
export interface DefinitionPage {
  name: string;
  arn: string;
  type: string;
  text: string;
  states: { name: string; type: string; line: number; depth: number }[];
  /** The lines that name a Lambda function; `ref` reads it (its ARN when it's elsewhere). */
  calls: { line: number; state: string; function: string; ref: string }[];
}
