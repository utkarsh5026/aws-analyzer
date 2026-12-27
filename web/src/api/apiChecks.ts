/**
 * An API Gateway API's Why, Test, Check-up and What changed tabs as the server sends them
 * (/api/apigateway/api-checks/<tab>/<api>, server/api_checks.py): where calls stop and why one failed, what a test
 * call got back, every route at every check, and what changed around the day errors began.
 */

import type { NimAnswer } from "../lib/nimAnswers";
import type { ListedCall, LogState, TabApi, TabVerdict } from "./apiTabs";

/** One of the six gates a call goes through: 'ok', 'bad', 'warn', 'skip' (never reached) or 'unknown'. */
export interface GateStep {
  key: string;
  name: string;
  state: string;
  words: string;
  /** What the gate does, in plain words. */
  about: string;
  /** How many of the log's calls it stopped. */
  stopped: number;
}

export interface ErrorKind {
  key: string;
  /** '403 Forbidden'. */
  title: string;
  /** What a caller sees, to paste. */
  sample: string;
  means: string;
  whose: string;
}

/** One reason for an error, checked: 'it', 'likely', 'no' (ruled out) or 'unknown'. */
export interface Reason {
  state: string;
  gate: string;
  title: string;
  why: string;
  command: string;
  /** The page's tab that shows more, '' for none. */
  tab: string;
  headline: string;
}

export interface WhyAnswer {
  kind: string;
  title: string;
  means: string;
  whose: string;
  route: string;
  verdict: TabVerdict;
  gates: GateStep[];
  reasons: Reason[];
  status: number | null;
  /** The route was read from the log, since the caller's error didn't name one. */
  is_from_log: boolean;
}

export interface WhyPage {
  api: TabApi;
  log: LogState;
  gates: GateStep[];
  gates_say: string;
  calls: number;
  kinds: ErrorKind[];
  routes: string[];
  answer: WhyAnswer | null;
  call: ListedCall | null;
  answers: NimAnswer[];
  read_at: string;
  errors: Record<string, string>;
}

export interface TestRoute {
  key: string;
  method: string;
  path: string;
  /** The names in its path to fill in. */
  params: string[];
  /** Who guards it ('Cognito', 'IAM'), '' for anyone. */
  guard: string;
  needs_token: boolean;
  needs_key: boolean;
  is_signed: boolean;
  /** 'Authorization header'. */
  token_place: string;
  function: string;
  /** Whether it's really sent; `cant` says why it isn't. */
  sends: boolean;
  cant: string;
  url: string;
  command: string;
  usual_ms: number | null;
  gates: GateStep[];
  verdict: TabVerdict;
  answers: NimAnswer[];
}

export interface TestPage {
  api: TabApi;
  routes: TestRoute[];
  has_log: boolean;
  read_at: string;
  errors: Record<string, string>;
}

export interface TestResult {
  route: string;
  url: string;
  /** Null when nothing answered. */
  status: number | null;
  took_ms: number;
  verdict: TabVerdict;
  gates: GateStep[];
  headers: [string, string][];
  body: string;
  size: number;
  request_id: string;
  /** The kind of error to ask the Why tab about, '' when it worked. */
  kind: string;
  /** Whether a web page could read the answer; null when no origin was given. */
  is_readable: boolean | null;
  usual_ms: number | null;
  times: number[];
  statuses: (number | null)[];
  times_say: string;
  sent_at: string;
}

export interface GatewayRunLine {
  time: string;
  text: string;
  is_error: boolean;
}

export interface GatewayRun {
  function: string;
  request_id: string;
  lines: GatewayRunLine[];
  note: string;
  duration_ms: number | null;
  status: string;
}

/** What a test left in the logs so far: both null until CloudWatch has them. */
export interface Traced {
  call: ListedCall | null;
  run: GatewayRun | null;
}

export interface RouteCheck {
  column: string;
  state: string;
  words: string;
  about: string;
  command: string;
}

export interface CheckColumn {
  key: string;
  name: string;
  /** The question it answers. */
  asks: string;
}

export interface CheckedRoute {
  route: string;
  method: string;
  path: string;
  state: string;
  function: string;
  checks: RouteCheck[];
}

export interface CheckupPage {
  api: TabApi;
  verdict: TabVerdict;
  columns: CheckColumn[];
  routes: CheckedRoute[];
  passing: string[];
  /** The routes that can be called with nothing to fill in. */
  can_test: string[];
  answers: NimAnswer[];
  read_at: string;
  errors: Record<string, string>;
}

export interface SafeTests {
  tests: { route: string; check: RouteCheck }[];
}

export interface FieldChange {
  name: string;
  before: string;
  after: string;
}

export interface RouteChange {
  /** 'added', 'removed' or 'changed'. */
  kind: string;
  route: string;
  means: string;
  fields: FieldChange[];
}

export interface ChangeEvent {
  when: string;
  /** 'deployed' or 'function'. */
  kind: string;
  title: string;
  detail: string;
  function: string;
  is_suspect: boolean;
}

export interface ErrorDay {
  day: string;
  calls: number;
  errors: number;
}

export interface ChangesPage {
  api: TabApi;
  days: number;
  until?: string | null;
  verdict: TabVerdict;
  daily: ErrorDay[];
  /** The day errors began, null when they didn't jump. */
  began: string | null;
  events: ChangeEvent[];
  waiting: RouteChange[];
  knows_waiting: boolean;
  /** It serves edits at once (auto-deploy, or a WebSocket or HTTP API set so). */
  is_always_live: boolean;
  deploy: string;
  other: string;
  differs: RouteChange[];
  answers: NimAnswer[];
  read_at: string;
  errors: Record<string, string>;
}
