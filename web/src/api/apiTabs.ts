/**
 * An API Gateway API's page's other tabs as the server sends them (GET /api/apigateway/api-tabs/<tab>/<api>?stage=
 * &since=&until=, server/api_tabs.py): Errors (why calls failed), Performance (how long they take), Calls (every call
 * the access log recorded), Routes (who may call what) and Stages (the stages side by side).
 */

import type { NimAnswer } from "../lib/nimAnswers";
import type { PageFinding } from "./errors";

/** Which API and stage a tab is about, and the window its log was read over. */
export interface TabApi {
  id: string;
  name: string;
  kind: string;
  region: string;
  stage: string;
  stages: string[];
  limit_ms: number;
  log_group: string;
  since: string | null;
  until: string | null;
  /** 'the last 24 hours', '' when no log was read. */
  window: string;
}

/** Whether the access log was read: 'read', 'none' (the stage keeps none) or 'refused' (with its code). */
export interface LogState {
  state: "read" | "none" | "refused";
  code: string;
  truncated: boolean;
  calls: number;
  /** The $context variables worth logging that it leaves out. */
  missing: string[];
}

export interface TabVerdict {
  headline: string;
  detail: string;
  tone: string;
}

export interface CallSlice {
  start: string;
  calls: number;
  failed: number;
}

export interface FailedCall {
  time: string;
  latency_ms: number | null;
  request_id: string;
  lambda_request: string;
}

/** One way calls failed: its status, route and error, what it means and what to do, and when each failed. */
export interface FailureCase {
  key: string;
  status: number | null;
  route: string;
  error: string;
  count: number;
  /** Of the failed calls, 0 to 1. */
  share: number;
  title: string;
  doing: string;
  means: string;
  steps: string[];
  /** 'still failing' or 'stopped'. */
  state: string;
  newest: string;
  function: string;
  times: string[];
  newest_calls: FailedCall[];
  lambda_request: string;
}

export interface ErrorsTab {
  api: TabApi;
  log: LogState;
  verdict: TabVerdict;
  calls: number;
  failed: number;
  server_errors: number;
  refused: number;
  /** '504 ×36 · 502 ×1'. */
  server_words: string;
  refused_words: string;
  slice_minutes: number;
  slices: CallSlice[];
  cases: FailureCase[];
  cloudwatch_5xx: number | null;
  cloudwatch_4xx: number | null;
  findings: PageFinding[];
  passing: string[];
  read_at: string;
  errors: Record<string, string>;
  /** What Nim answers when asked; empty when nothing's wrong. */
  answers: NimAnswer[];
}

export interface TimedCall {
  time: string;
  latency_ms: number;
  status: number | null;
  route: string;
  at_limit: boolean;
}

/** One route's times: the fastest, median, 95th percentile and slowest against how long API Gateway waits. */
export interface RouteTiming {
  route: string;
  calls: number;
  fastest_ms: number | null;
  median_ms: number | null;
  p95_ms: number | null;
  slowest_ms: number | null;
  waits_ms: number;
  function: string;
  function_timeout_s: number | null;
  at_limit: number;
  tone: string;
}

/** One part of where calls' time goes: 'authorizer', 'backend' or 'API Gateway'. */
export interface TimePart {
  part: string;
  median_ms: number;
  share: number;
}

export interface PerformanceTab {
  api: TabApi;
  log: LogState;
  verdict: TabVerdict;
  median_ms: number | null;
  p95_ms: number | null;
  cloudwatch_p95_ms: number | null;
  at_limit: number;
  backend_share: number | null;
  authorizer_ms: number | null;
  calls: TimedCall[];
  routes: RouteTiming[];
  split: TimePart[];
  findings: PageFinding[];
  passing: string[];
  read_at: string;
  errors: Record<string, string>;
}

export interface ListedCall {
  time: string;
  request_id: string;
  method: string;
  path: string;
  route: string;
  status: number | null;
  latency_ms: number | null;
  integration_ms: number | null;
  authorizer_ms: number | null;
  why: string;
  lambda_request: string;
  ip: string;
  user: string;
  waits_ms: number;
  function: string;
  at_limit: boolean;
}

export interface CallsTab {
  api: TabApi;
  log: LogState;
  calls: ListedCall[];
  /** Route key -> the command that calls it. */
  commands: Record<string, string>;
  read_at: string;
  errors: Record<string, string>;
}

/** A route as the Overview lists it. */
export interface RouteLine {
  key: string;
  method: string;
  path: string;
  auth: string;
  is_open: boolean;
  backend: string;
  target: string;
  waits_ms: number;
  calls: number | null;
  errors_5xx: number | null;
  rate_5xx: number | null;
  p95_ms: number | null;
  tone: string;
  why: string;
}

export interface RouteCard {
  line: RouteLine;
  /** 'Lambda', 'HTTP', 'AWS service', 'mock', 'VPC link' or 'none'. */
  backend_kind: string;
  backend_name: string;
  authorizer: string;
  api_key: boolean;
  sentence: string;
  command: string;
}

export interface Guard {
  label: string;
  kind: string;
  reads: string;
  function: string;
  issuer: string;
  routes: string[];
  is_open: boolean;
}

export interface RoutesTab {
  api: TabApi;
  verdict: TabVerdict;
  routes: RouteCard[];
  routes_from: string;
  guards: Guard[];
  open_routes: number;
  findings: PageFinding[];
  passing: string[];
  read_at: string;
  errors: Record<string, string>;
}

export interface StageValue {
  text: string;
  tone: string;
}

export interface StageRow {
  setting: string;
  /** One per stage, in the order of `stages`. */
  values: StageValue[];
  differs: boolean;
}

export interface StageFix {
  stage: string;
  level: string;
  title: string;
  why: string;
  command: string;
}

export interface LogField {
  variable: string;
  words: string;
  logged: boolean;
  wanted: boolean;
}

export interface StageLog {
  stage: string;
  group: string;
  is_json: boolean;
  fields: LogField[];
}

export interface StagesTab {
  api: TabApi;
  verdict: TabVerdict;
  stages: string[];
  rows: StageRow[];
  fixes: StageFix[];
  logs: StageLog[];
  passing: string[];
  read_at: string;
  errors: Record<string, string>;
}
