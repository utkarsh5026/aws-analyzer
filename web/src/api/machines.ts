/** What GET /api/stepfunctions/machines answers: the region's state machines, read in two steps. */

import type { Part } from "../blocks/types";
import type { PageFinding } from "./errors";

/** The steps the list is read in, in order: the state machines and their definitions, then CloudWatch's numbers. */
export type MachineListStep = "list" | "numbers";

/** One state machine's line in the list, as far as the steps have read it (server/sfn_list.py's ListedMachine). */
export interface ListedMachine {
  name: string;
  arn: string;
  /** STANDARD or EXPRESS. */
  type: string;
  status: string;
  description: string;
  created: string | null;
  /** Its logging level: OFF, ALL, ERROR, FATAL, or '' when it couldn't be described. */
  log_level: string;
  tracing: boolean;
  /** How many states its definition has, nested ones included. */
  states: number;
  /** The Lambda functions its states call. */
  functions: string[];
  /** The state machines its states start. */
  children: string[];
  keeps_history: boolean;
  /** Its dot: 'bad', 'warn', 'ok', 'idle', or '' before CloudWatch is read. */
  tone: string;
  headline: string;
  warnings: number;
  findings: PageFinding[];
  started: number | null;
  succeeded: number | null;
  unsuccessful: number | null;
  failed: number | null;
  timed_out: number | null;
  aborted: number | null;
  throttled: number | null;
  /** The share of started executions that didn't succeed; null with none started. */
  failure_rate: number | null;
  avg_ms: number | null;
  monthly_cost: number | null;
  /** (started, didn't succeed) a day over the list's days, oldest first. */
  trend: [number, number][];
  /** Its place in a "problems first" order, compared item by item, higher first. */
  rank: number[];
  /** Why it couldn't be described, in words; '' when it was. */
  describe_error: string;
}

/** A note above the list, its words as parts. */
export interface MachineListNote {
  level: string;
  message: string;
  parts: Part[];
}

/** The state machines in a region as far as `steps` have read them. */
export interface MachineList {
  region: string;
  steps: MachineListStep[];
  days: number;
  until: string | null;
  machines: ListedMachine[];
  notes: MachineListNote[];
  metrics_read: number;
  read_cost: number;
  read_at: string;
  from_memory: boolean;
}
