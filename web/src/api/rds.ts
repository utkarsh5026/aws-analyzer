/** What the RDS pages read: the region's databases (server/rds_list.py), one of them and its load (rds_pages.py). */

import type { Part } from "../blocks/types";
import type { NimAnswer } from "../lib/nimAnswers";
import type { PageFinding } from "./errors";
import type { SqlQuestion } from "./redshift";

export type DatabaseListStep = "list" | "usage";
export type LimitKey = "storage" | "connections" | "memory" | "capacity" | "cpu" | "speed";

/** One thing an instance could run out of: `share` is how much of it is used, 0 to 1. */
export interface Limit {
  key: LimitKey;
  label: string;
  member: string;
  share: number;
  says: string;
  tone: string;
  /** In how many days a disk that fills is full. */
  days: number | null;
  /** The share from which it's a worry, 0 to 1. */
  warns_at: number;
}

export interface ListedDatabase {
  ref: string;
  kind: "instance" | "cluster";
  name: string;
  engine: string;
  version: string;
  size: string;
  members: string[];
  copy_of: string;
  status: string;
  tone: string;
  why: string;
  findings: PageFinding[];
  limits: Limit[];
  closest: Limit | null;
  monthly_cost: number | null;
  rank: number[];
}

export interface DatabaseListing {
  region: string;
  steps: DatabaseListStep[];
  days: number;
  until?: string | null;
  databases: ListedDatabase[];
  notes: { level: string; message: string; parts: Part[] }[];
  metrics_read: number;
  read_cost: number;
  read_at: string;
}

export interface DatabaseInfo {
  ref: string;
  kind: "instance" | "cluster";
  name: string;
  arn: string;
  region: string;
  engine: string;
  engine_title: string;
  version: string;
  status: string;
  size: string;
  storage: { kind: string; size_gb: number; grows_to_gb: number; iops: number; throughput: number };
  most_acus: number | null;
  is_aurora: boolean;
  is_multi_az: boolean;
  is_encrypted: boolean;
  is_public: boolean;
  is_protected: boolean;
  is_stopped: boolean;
  backup_days: number;
  copy_of: string;
  copies: string[];
  parameter_group: string;
  maintenance_window: string;
  created: string | null;
  endpoint: string;
  reader_endpoint: string;
  port: number | null;
  first_database: string;
  log_groups: string[];
  vpc: string;
  subnets: string[];
  security_groups: string[];
  roles: string[];
}

/** One hour of an instance: CPU in percent, memory and disk in bytes, latencies in ms, lag in seconds. */
export interface HourUse {
  time: string;
  cpu: number | null;
  connections: number | null;
  memory_free: number | null;
  disk_free: number | null;
  reads: number | null;
  writes: number | null;
  read_ms: number | null;
  write_ms: number | null;
  load: number | null;
  credits: number | null;
  burst: number | null;
  lag: number | null;
  acus: number | null;
}

export interface PageMember {
  name: string;
  instance_class: string;
  status: string;
  zone: string;
  is_writer: boolean;
  /** For how many days the queries behind its load are kept, 0 when they aren't. */
  load_days: number;
  vcpus: number | null;
  memory_gb: number | null;
  most_connections: number | null;
  most_iops: number | null;
  limits: Limit[];
  hours: HourUse[];
}

export interface DatabaseEvent {
  time: string;
  source: string;
  message: string;
  categories: string[];
}

export interface Support {
  major: string;
  standard_ends: string | null;
  extended_starts: string | null;
  extended_ends: string | null;
}

export interface DatabasePage {
  database: DatabaseInfo;
  days: number;
  until?: string | null;
  read_at: string;
  verdict: { headline: string; detail: string; tone: string; label: string };
  limits: Limit[];
  members: PageMember[];
  findings: PageFinding[];
  /** What Nim can say when asked. */
  answers: NimAnswer[];
  passing: string[];
  support: Support | null;
  maintenance: { action: string; about: string; applied_at: string | null; is_forced: boolean }[];
  questions: SqlQuestion[];
  events: DatabaseEvent[];
  cost: { label: string; monthly: number; basis: string }[];
  cost_note: string;
  notes: string[];
}

export interface PageQuery {
  id: string;
  text: string;
  load: number;
  /** Its part of the instance's load, 0 to 1. */
  share: number;
  waits: { name: string; says: string; load: number }[];
  calls_per_second: number | null;
  ms_per_call: number | null;
  /** What usually helps, what the load would be without it, and its EXPLAIN; each '' when there's nothing to say. */
  help: { says: string; without: string; explain: string };
  /** Its load at each of the history's times; empty when it isn't known. */
  over_time: number[];
}

/** The load over time: a value every `minutes`, by what the sessions waited for, the largest first. */
export interface LoadHistory {
  minutes: number;
  times: string[];
  waits: { says: string; values: number[] }[];
  peak: { load: number; at: string; hours_over: number } | null;
}

export interface LoadPage {
  member: string;
  hours: number;
  /** The sessions at work at once, on average. */
  total: number;
  vcpus: number | null;
  verdict: { headline: string; detail: string; tone: string };
  queries: PageQuery[];
  history: LoadHistory | null;
  notes: string[];
  read_at: string;
}
