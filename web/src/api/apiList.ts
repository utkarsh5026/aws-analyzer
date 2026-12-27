/** What GET /api/apigateway/apis answers: the region's APIs, read in two steps. */

import type { Part } from "../blocks/types";
import type { PageFinding } from "./errors";

/** The steps the list is read in, in order: the APIs with their routes and stages, then CloudWatch's numbers. */
export type ApiListStep = "list" | "numbers";

/** One API's line in the list, as far as the steps have read it (server/apigw_list.py's ListedApi). */
export interface ListedApi {
  id: string;
  name: string;
  /** REST, HTTP or WEBSOCKET. */
  kind: string;
  /** How its kind is said: 'REST', 'HTTP', 'WebSocket'. */
  kind_label: string;
  description: string;
  created: string | null;
  stages: string[];
  routes: number;
  open_routes: number;
  /** Who may call it, in a few words: 'Cognito, IAM', 'none on 2 routes'; '' before its routes are read. */
  auth: string;
  functions: string[];
  /** Whether a stage keeps an access log (true for one with no stage: there's nothing to trace). */
  has_access_log: boolean;
  /** Its pill: a word or two, its tone ('bad', 'warn', 'ok', 'idle', '' before CloudWatch is read) and why. */
  status: string;
  tone: string;
  why: string;
  headline: string;
  warnings: number;
  findings: PageFinding[];
  requests: number | null;
  errors_4xx: number | null;
  errors_5xx: number | null;
  /** Shares of its calls; null with no calls. */
  rate_4xx: number | null;
  rate_5xx: number | null;
  /** How long its slowest 5% of calls take, and the most API Gateway waits (29 s, 30 s for HTTP). */
  p95_ms: number | null;
  latency_ms: number | null;
  limit_ms: number;
  monthly_cost: number | null;
  /** What its bill is made of, when it's worth a word: 'most of the bill', '$14.60 of it cache'. */
  cost_note: string;
  /** (calls, server errors) a day over the list's days, oldest first. */
  trend: [number, number][];
  /** Its place in a "problems first" order, compared item by item, higher first. */
  rank: number[];
  /** Why it couldn't be read whole, in words; '' when it was. */
  read_error: string;
}

/** A note above the list, its words as parts. */
export interface ApiListNote {
  level: string;
  message: string;
  parts: Part[];
}

/** The APIs in a region as far as `steps` have read them. */
export interface ApiList {
  region: string;
  steps: ApiListStep[];
  days: number;
  until: string | null;
  apis: ListedApi[];
  notes: ApiListNote[];
  metrics_read: number;
  read_cost: number;
  read_at: string;
  from_memory: boolean;
}
