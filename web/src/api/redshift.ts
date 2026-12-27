/** What the Redshift pages read: the region's warehouses (server/redshift_list.py) and one of them (redshift_pages.py). */

import type { Part } from "../blocks/types";
import type { NimAnswer } from "../lib/nimAnswers";
import type { PageFinding } from "./errors";

export type WarehouseListStep = "list" | "usage";
export type WarehouseKind = "cluster" | "serverless";

/** Shares (`waiting`, `idle`) are 0 to 1; `cpu_*` and `disk` are percent. null is a number this kind hasn't, or unread. */
export interface ListedWarehouse {
  ref: string;
  /** What its ARN ends in, which for a workgroup isn't its name. */
  id: string;
  kind: WarehouseKind;
  name: string;
  size: string;
  database: string;
  status: string;
  tone: string;
  why: string;
  findings: PageFinding[];
  cpu_average: number | null;
  cpu_peak: number | null;
  disk: number | null;
  waiting: number | null;
  idle: number | null;
  rpu_hours: number | null;
  stored_gb: number | null;
  monthly_cost: number | null;
  rank: number[];
}

export interface WarehouseListing {
  region: string;
  steps: WarehouseListStep[];
  days: number;
  until?: string | null;
  warehouses: ListedWarehouse[];
  notes: { level: string; message: string; parts: Part[] }[];
  metrics_read: number;
  read_cost: number;
  read_at: string;
}

export interface UsageLimit {
  id: string;
  amount: number;
  period: string;
  breach_action: string;
  used: number | null;
}

export interface WarehouseInfo {
  ref: string;
  kind: WarehouseKind;
  name: string;
  region: string;
  arn: string;
  size: string;
  status: string;
  version: string;
  database: string;
  endpoint: string;
  port: number | null;
  created: string | null;
  is_public: boolean;
  is_encrypted: boolean;
  is_multi_az: boolean;
  snapshot_days: number | null;
  next_maintenance: string | null;
  namespace: string;
  max_rpus: number | null;
  limits: UsageLimit[];
  log_exports: string[] | null;
  vpc: string;
  subnets: string[];
  security_groups: string[];
  roles: string[];
}

/** One hour: CPU and disk in percent, the most connections, and what Serverless used. */
export interface HourUse {
  time: string;
  cpu: number | null;
  disk: number | null;
  connections: number | null;
  health: number | null;
  rpu_hours: number | null;
  capacity: number | null;
  storage_mb: number | null;
}

/** A part of a whole: `share` is 0 to 1. */
export interface SharePart {
  key: string;
  label: string;
  amount: number;
  share: number;
}

export interface Advice {
  title: string;
  says: string;
  impact: string;
  commands: string[];
  database: string;
}

export interface SqlQuestion {
  question: string;
  reads_as: string;
  sql: string;
}

export interface WarehouseEvent {
  time: string;
  message: string;
  is_error: boolean;
  categories: string[];
}

export interface WarehousePage {
  warehouse: WarehouseInfo;
  days: number;
  until?: string | null;
  read_at: string;
  verdict: { headline: string; detail: string; tone: string; label: string };
  numbers: {
    cpu_average: number | null;
    cpu_peak: number | null;
    disk: number | null;
    waiting: number | null;
    idle: number | null;
    connections: number | null;
    stored_gb: number | null;
    rpu_hours: number | null;
    most_rpus: number | null;
    failed: number | null;
    monthly: number | null;
  };
  hours: HourUse[];
  findings: PageFinding[];
  /** What Nim can say when asked. */
  answers: NimAnswer[];
  passing: string[];
  stages: SharePart[];
  lengths: SharePart[];
  advice: Advice[];
  questions: SqlQuestion[];
  events: WarehouseEvent[];
  cost: { label: string; monthly: number; basis: string }[];
  cost_note: string;
  notes: string[];
}
