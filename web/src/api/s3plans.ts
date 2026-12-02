/**
 * The S3 page's plans as the server sends them (server/s3_plans.py): a share link and how long it really works, the
 * archive restore planner and its script, the empty-bucket planner, and why S3 refused a request. Times are ISO UTC.
 */

import type { PageFinding } from "./errors";

export interface QuickPick {
  label: string;
  asked_seconds: number;
  seconds: number;
}

export interface SharePage {
  uri: string;
  url: string;
  asked_seconds: number;
  seconds: number;
  ends_at: string;
  credentials_end: string | null;
  is_temporary: boolean;
  is_cut_short: boolean;
  why_shorter: string;
  picks: QuickPick[];
  command: string;
}

export interface RestoreTier {
  tier: string;
  wait: string;
  retrieval_usd: number;
  requests_usd: number;
  copy_usd: number;
  total_usd: number;
  available: boolean;
  why_not: string;
  sample_command: string;
}

export interface RestoreState {
  key: string;
  state: "archived" | "restoring" | "restored";
  until: string | null;
}

export interface ClassShare {
  storage_class: string;
  files: number;
  size: number;
}

export interface RestorePage {
  uri: string;
  days: number;
  files: number;
  size: number;
  other_files: number;
  scanned: number;
  cut_short: boolean;
  classes: ClassShare[];
  tiers: RestoreTier[];
  cheapest: string;
  restored: number;
  restoring: number;
  states_checked: number;
  states: RestoreState[];
  findings: PageFinding[];
  standard_price: number;
  prices_read: string;
}

export interface RestoreScript {
  name: string;
  text: string;
}

export interface EmptyPlan {
  bucket: string;
  is_versioned: boolean;
  objects: number | null;
  size: number;
  monthly_usd: number | null;
  uploads: number;
  uploads_cut_short: boolean;
  suggested: "delete_now" | "lifecycle";
  delete_code: string;
  lifecycle_json: string;
  lifecycle_command: string;
  delete_bucket_command: string;
  errors: Record<string, string>;
}

export interface EmptyPage {
  plan: EmptyPlan;
  list_requests: number;
  list_cost_usd: number;
  checks: PageFinding[];
}

export interface AccessCheck {
  step: number;
  title: string;
  state: "passed" | "failed" | "unknown" | "skipped";
  says: string;
  fix: string;
  fix_code: string;
}

export interface AccessPage {
  uri: string;
  action: string;
  action_words: string;
  principal: string;
  principal_name: string;
  caller: string | null;
  is_allowed: boolean;
  verdict: string;
  cause: number | null;
  checks: AccessCheck[];
  errors: Record<string, string>;
}

function query(params: Record<string, string | number>): string {
  const filled = Object.entries(params)
    .filter(([, value]) => value !== "")
    .map(([key, value]) => [key, String(value)]);
  return new URLSearchParams(filled).toString();
}

/** GET /api/s3/share: a link to `uri` asked to last `seconds`. */
export function shareAddress(uri: string, seconds: number): string {
  return `api/s3/share?${query({ uri, seconds })}`;
}

/** GET /api/s3/buckets/<bucket>/restore: the planner for the folder `prefix`. */
export function restoreAddress(bucket: string, prefix: string, days: number): string {
  return `api/s3/buckets/${encodeURIComponent(bucket)}/restore?${query({ prefix, days })}`;
}

/** GET .../restore/script: the script restoring the folder's archived files at `tier`. */
export function restoreScriptAddress(bucket: string, prefix: string, tier: string, days: number): string {
  return `api/s3/buckets/${encodeURIComponent(bucket)}/restore/script?${query({ prefix, tier, days })}`;
}

/** GET /api/s3/buckets/<bucket>/empty: the empty-bucket planner. */
export function emptyAddress(bucket: string): string {
  return `api/s3/buckets/${encodeURIComponent(bucket)}/empty`;
}

/** GET /api/s3/why403: why S3 refuses `action` on `uri` for `principal` ('' for you). */
export function why403Address(uri: string, action: string, principal: string): string {
  return `api/s3/why403?${query({ uri, action, principal })}`;
}
