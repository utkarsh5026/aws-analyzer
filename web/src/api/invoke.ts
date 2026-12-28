/**
 * The Invoke tab's shapes: what the tab starts from (GET .../invoke/setup, server/lambda_invoke.py), and the calls made
 * to the function side by side (server/invoke_calls.py): POST .../invoke queues one, GET .../invoke/calls answers the
 * ones that changed since the page last looked.
 */

import { api, apiDelete } from "./client";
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

export interface InvokeNote {
  text: string;
  level: string;
}

export interface InvokeAsked {
  event: string;
  qualifier: string;
  dry_run: boolean;
  /** What the page calls the event, said beside the call. */
  label: string;
}

/** How far a call got: waiting for its turn, sent, or over one way or another. */
export type CallState = "waiting" | "running" | "answered" | "failed" | "cancelled";

/** One call to the function (server/invoke_calls.py's Call). */
export interface InvokeCall {
  number: number;
  label: string;
  event: string;
  qualifier: string;
  dry_run: boolean;
  job: string;
  state: CallState;
  asked_at: string;
  sent_at: string | null;
  ended_at: string | null;
  /** While it runs, the run its lines are most likely from: Lambda says which one is its own when it answers. */
  run: RunInfo | null;
  page: InvokePage | null;
  notes: InvokeNote[];
}

/** What changed on a function's board since a version of it, with the numbers of every call there still is. */
export interface CallsLook {
  board: string;
  version: number;
  /** The server's clock, which the calls' times are in. */
  now: string;
  at_once: number;
  /** Its log is still followed: for calls under way, or for the times of an answered one's lines. */
  is_watched: boolean;
  numbers: number[];
  calls: InvokeCall[];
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

/** Queues a call and answers its number. */
export async function sendCall(name: string, asked: InvokeAsked): Promise<number> {
  const answer = await api<{ number: number }>(invokePath(name), asked);
  return answer.number;
}

/** The calls that changed since `version` of `board`, or all of them for another board. */
export function lookAtCalls(name: string, board: string, version: number): Promise<CallsLook> {
  return api<CallsLook>(`${invokePath(name)}/calls?${new URLSearchParams({ board, after: String(version) })}`);
}

/** Takes back a call that's still waiting for its turn. */
export function takeBackCall(name: string, number: number): Promise<CallsLook> {
  return apiDelete<CallsLook>(`${invokePath(name)}/calls/${number}`);
}

/** Forgets the calls that are over. */
export function clearCalls(name: string): Promise<CallsLook> {
  return apiDelete<CallsLook>(`${invokePath(name)}/calls`);
}
