/** One Lambda run's page as the server sends it (server/lambda_run.py), in its three reads. */

import type { Part } from "../blocks/types";
import type { RunInfo } from "./types";

export interface RunVerdict {
  headline: string;
  detail: string;
  tone: string;
}

/** A stretch of the run between two of its log lines, in seconds from its start. */
export interface TimePart {
  start: number;
  end: number;
  seconds: number;
  /** The line it follows; '' before the first. */
  after: string;
}

/** GET .../runs/<request id>: the run, and what its log says. */
export interface RunPage {
  function: string;
  region: string;
  log_group: string;
  timeout_s: number;
  memory_mb: number;
  run: RunInfo;
  verdict: RunVerdict;
  time_parts: TimePart[];
  read_at: string;
}

/** How far a run got on a line: '' when that isn't known. */
export type Reached = "ran" | "maybe" | "stopped" | "not reached" | "";

/** A place the run's code goes: an AWS call, another call that writes, or the line it stopped on. */
export interface RunStop {
  name: string;
  code: string;
  file: string;
  line: number;
  state: Reached;
  changes: boolean;
}

export interface CodeMark {
  file: string;
  line: number;
  kind: string;
  label: string;
  detail: string;
}

export interface RunCodeLine {
  number: number;
  text: string;
  state: Reached;
  is_new: boolean;
  marks: CodeMark[];
  /** When it logged something, in seconds from the run's start. */
  logged_at: number[];
}

export interface RunCode {
  file: string;
  /** The line it stopped on, 0 when it didn't or that isn't known. */
  line: number;
  lines: RunCodeLine[];
  version: string;
  /** $LATEST was updated after the run, so it may have run other code. */
  changed: boolean;
  since_version: string;
  note: string;
}

/** GET .../runs/<request id>/story: the run's code, what called it and what comes of its event. */
export interface RunSide {
  verdict: RunVerdict;
  means: Part[];
  steps: Part[][];
  caller: { kind: string; source: string; basis: string };
  stops: RunStop[];
  next_step: string;
  left_behind: string;
  code: RunCode;
}

export interface FieldShare {
  name: string;
  test: string;
  like: number;
  good: number;
  differs: boolean;
}

export interface SideField {
  name: string;
  here: string;
  there: string;
  differs: boolean;
}

export interface SameInput {
  line: string;
  failed: number;
  worked: number;
  request_ids: string[];
}

export interface RunComparison {
  headline: string;
  detail: string;
  like_words: string;
  like: number;
  good: number;
  fields: FieldShare[];
  nearest: { request_id: string; start: string; fields: SideField[] } | null;
  same_input: SameInput | null;
}

/** GET .../runs/<request id>/compare: the run against the others of that day. */
export interface RunsAround {
  comparison: RunComparison;
  since: string;
  until: string;
  runs: number;
  truncated: boolean;
  failed_before: string;
  failed_after: string;
}
