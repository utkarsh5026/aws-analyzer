/**
 * An API Gateway API's page as the server sends it (GET /api/apigateway/apis/<api>?stage=&days=,
 * server/api_pages.py): the verdict, the strip's numbers, calls and 5xx a day, each route with where it goes, the
 * backends the routes call, how calls failed in the access log's last day, what to fix and what it costs.
 */

import type { NimAnswer } from "../lib/nimAnswers";
import type { GateStep } from "./apiChecks";
import type { PageFinding } from "./errors";

export interface PageApi {
  id: string;
  name: string;
  /** 'REST', 'HTTP' or 'WEBSOCKET'. */
  kind: string;
  kind_label: string;
  region: string;
  endpoint_type: string;
  description: string;
  url: string;
  /** The stage the page reads, '' when it has none. */
  stage: string;
  stages: string[];
  routes: number;
  created: string | null;
}

export interface ApiVerdict {
  headline: string;
  detail: string;
  /** 'bad', 'warn', 'ok', or '' when it has no calls or no stage. */
  tone: string;
}

export interface ApiNumbers {
  /** 'calls', or 'messages' for a WebSocket API. */
  unit: string;
  requests: number;
  errors_5xx: number;
  errors_4xx: number;
  /** Shares, 0 to 1. */
  rate_5xx: number;
  rate_4xx: number;
  latency_ms: number | null;
  p95_ms: number | null;
  integration_ms: number | null;
  /** How long API Gateway waits for a backend at most. */
  limit_ms: number;
}

export interface ApiDay {
  day: string;
  requests: number;
  errors_5xx: number;
}

export interface RouteLine {
  key: string;
  method: string;
  path: string;
  auth: string;
  is_open: boolean;
  /** The key of the Backend it calls. */
  backend: string;
  target: string;
  waits_ms: number;
  calls: number | null;
  errors_5xx: number | null;
  rate_5xx: number | null;
  p95_ms: number | null;
  /** 'bad' failing, 'warn' slow or open to anyone, '' fine. */
  tone: string;
  why: string;
}

export interface Backend {
  key: string;
  /** 'Lambda', 'HTTP', 'AWS service', 'mock', 'VPC link' or 'none'. */
  kind: string;
  label: string;
  routes: string[];
  timeout_s: number | null;
  tone: string;
  problem: string;
}

export interface Cause {
  status: number | null;
  route: string;
  error: string;
  count: number;
  share: number;
  means: string;
}

export interface ApiCostPart {
  label: string;
  monthly: number;
  basis: string;
}

export interface ApiPage {
  api: PageApi;
  days: number;
  until?: string | null;
  read_at: string;
  verdict: ApiVerdict;
  numbers: ApiNumbers | null;
  daily: ApiDay[];
  routes: RouteLine[];
  /** Where the routes' numbers come from ('CloudWatch, 7 days', 'the access log, 24h'), '' when there are none. */
  routes_from: string;
  backends: Backend[];
  causes: Cause[];
  /** Where the causes come from ('24h of its access log'), or why there are none ('no access log', 'not read'). */
  causes_from: string;
  findings: PageFinding[];
  passing: string[];
  cost: ApiCostPart[];
  monthly: number;
  notes: string[];
  errors: Record<string, string>;
  /** Where the log's calls stop, empty when the stage keeps no access log. */
  gates: GateStep[];
  gates_say: string;
  /** What Nim can be asked about the API. */
  answers: NimAnswer[];
}
