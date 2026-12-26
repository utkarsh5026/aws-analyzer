/**
 * The Invoke tab's shapes (server/lambda_invoke.py): what the tab starts from (GET .../invoke/setup), the call it
 * starts as a job (POST .../invoke) and the events that job sends: 'sent', 'lines' while it runs, then 'invoked' with
 * the call as the tab draws it, or a 'note' when it couldn't be made.
 */

import { api } from "./client";
import type { PageFinding } from "./errors";
import type { RunInfo } from "./types";

/** What a call can run: $LATEST, an alias (with the version it points at) or a published version. */
export interface Qualifier {
  name: string;
  kind: "latest" | "alias" | "version";
  version: string;
}

/** An event a test can start from, the most telling first. */
export interface StartingEvent {
  label: string;
  note: string;
  /** The event as indented JSON. */
  event: string;
  /** 'failed' or 'worked' (logged by one of its runs), 'trigger' (shaped like what calls it) or 'sample'. */
  kind: string;
  at: string | null;
  request_id: string;
}

export interface InvokeSetup {
  function: string;
  region: string;
  timeout_s: number;
  memory_mb: number;
  architecture: string;
  runtime: string;
  qualifiers: Qualifier[];
  events: StartingEvent[];
  max_event_bytes: number;
  errors: Record<string, string>;
}

export interface InvokeVerdict {
  headline: string;
  detail: string;
  tone: string;
}

/** One call as the tab draws it. */
export interface InvokePage {
  function: string;
  region: string;
  qualifier: string;
  version: string;
  request_id: string;
  dry_run: boolean;
  ok: boolean;
  function_error: string;
  status_code: number;
  verdict: InvokeVerdict;
  started: string | null;
  round_trip_s: number | null;
  duration_ms: number | null;
  billed_ms: number | null;
  init_ms: number | null;
  memory_mb: number;
  max_memory_mb: number | null;
  timeout_s: number;
  cost: number | null;
  answer: unknown;
  answer_bytes: number;
  answer_is_json: boolean;
  event_bytes: number;
  run: RunInfo | null;
  logs_from: string;
  whole_log: boolean;
  findings: PageFinding[];
  passing: string[];
  trace: Record<string, string> | null;
  command: string;
  errors: Record<string, string>;
}

/** The job's 'sent' event: the moment the call left, and what it runs. */
export interface Sent {
  at: string;
  function: string;
  qualifier: string;
  dry_run: boolean;
  timeout_s: number;
}

/** A 'lines' event: the runs that began since the call was sent, as the Logs tab's runs, and the ones going now. */
export interface LiveLines {
  read_at: string;
  runs: RunInfo[];
  running: { request_id: string; started: string; seconds: number }[];
}

export interface InvokeNote {
  text: string;
  level: string;
}

export interface InvokeAsked {
  event: string;
  qualifier: string;
  dry_run: boolean;
}

function invokePath(name: string): string {
  return `api/lambda_functions/functions/${encodeURIComponent(name)}/invoke`;
}

/** GET .../invoke/setup. */
export function setupAddress(name: string): string {
  return `${invokePath(name)}/setup`;
}

/** The address of whether you may run it, or one alias or version of it. */
export function invokeAccessAddress(name: string, qualifier: string): string {
  return `${invokePath(name)}/access${qualifier ? `?${new URLSearchParams({ qualifier })}` : ""}`;
}

/** POSTs the call and answers the job that makes it. */
export async function startInvoke(name: string, asked: InvokeAsked): Promise<string> {
  const answer = await api<{ job: { id: string } }>(invokePath(name), asked);
  return answer.job.id;
}
