/** What the Glue pages read: the region's jobs (server/glue_list.py), one job, one of its runs and its log (glue_pages.py). */

import type { Part } from "../blocks/types";
import type { NimAnswer } from "../lib/nimAnswers";
import type { PageFinding } from "./errors";
import type { WrittenLine } from "./logLine";

export type JobListStep = "list" | "runs";

export interface Verdict {
  headline: string;
  detail: string;
  tone: string;
}

/** A run: how it went ('ok', 'bad', 'going' or 'idle'), why it failed, how long it took and what it cost. */
export interface JobRun {
  id: string;
  label: string;
  tone: string;
  why: string;
  cause: string;
  started: string | null;
  ended: string | null;
  seconds: number;
  dpu_hours: number | null;
  cost: number | null;
  attempt: number;
  trigger: string;
  size: string;
  version: string;
  is_flex: boolean;
}

export interface ListedJob {
  name: string;
  kind: string;
  version: string;
  size: string;
  starts: string;
  status: string;
  tone: string;
  why: string;
  findings: PageFinding[];
  runs: number;
  failed: number;
  typical_seconds: number | null;
  recent: JobRun[];
  cost: number;
  failed_cost: number;
  monthly: number | null;
  rank: number[];
}

export interface JobListing {
  region: string;
  steps: JobListStep[];
  days: number;
  until: string | null;
  jobs: ListedJob[];
  notes: { level: string; message: string; parts: Part[] }[];
  read_at: string;
}

export interface GlueJob {
  name: string;
  region: string;
  kind: string;
  version: string;
  size: string;
  description: string;
  script: string;
  python: string;
  is_flex: boolean;
  timeout: number;
  has_timeout: boolean;
  max_retries: number;
  most_at_once: number;
  role: string;
  connections: string[];
  security_configuration: string;
  settings: Record<string, string>;
  argument_names: string[];
  created: string | null;
  changed: string | null;
}

export interface JobTrigger {
  name: string;
  starts: string;
  status: string;
  tone: string;
  workflow: string;
}

export interface JobCause {
  kind: string;
  title: string;
  means: string;
  fix: string;
  said: string;
  line: number | null;
  runs: number;
  cost: number;
  newest: JobRun;
  is_now: boolean;
}

export interface JobPage {
  job: GlueJob;
  since: string | null;
  until: string | null;
  read_at: string;
  verdict: Verdict;
  numbers: {
    runs: number;
    failed: number;
    going: number;
    typical_seconds: number | null;
    longest_seconds: number | null;
    cost: number;
    failed_cost: number;
    monthly: number | null;
  };
  runs: JobRun[];
  is_cut: boolean;
  causes: JobCause[];
  findings: PageFinding[];
  passing: string[];
  triggers: JobTrigger[];
  cost: { label: string; amount: number; basis: string }[];
  cost_note: string;
  notes: string[];
  /** What Nim answers when asked; empty when nothing's wrong. */
  answers: NimAnswer[];
}

/** A run's Spark metrics at one moment: heaps and CPU as shares from 0 to 1, workers as counts. */
export interface MetricPoint {
  at: string;
  driver_heap: number | null;
  executor_heap: number | null;
  cpu: number | null;
  executors: number | null;
  needed: number | null;
}

export interface RunPage {
  job: GlueJob;
  run: JobRun;
  read_at: string;
  verdict: Verdict;
  findings: PageFinding[];
  said: string;
  line: number | null;
  typical: number | null;
  attempts: JobRun[];
  before: JobRun | null;
  changes: string[];
  points: MetricPoint[];
  use: { needed: number; had: number } | null;
  is_measured: boolean;
  timeout: number;
  argument_names: string[];
  notes: string[];
}

export interface RunLog {
  streams: { key: string; label: string; group: string; name: string }[];
  picked: string;
  group: string;
  lines: WrittenLine[];
  script_line: number | null;
  missing: string;
}
