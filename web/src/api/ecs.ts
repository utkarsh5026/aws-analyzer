/** What the ECS pages read: the region's services (server/ecs_list.py), one service (ecs_pages.py) and a task's lines. */

import type { Part } from "../blocks/types";
import type { NimAnswer } from "../lib/nimAnswers";
import type { PageFinding } from "./errors";
import type { WrittenLine } from "./logLine";

export type EcsListStep = "list" | "usage";

export interface ListedService {
  ref: string;
  name: string;
  cluster: string;
  launch: string;
  size: string;
  definition: string;
  running: number;
  desired: number;
  pending: number;
  failed: number;
  status: string;
  tone: string;
  why: string;
  findings: PageFinding[];
  cpu_peak: number | null;
  memory_peak: number | null;
  monthly_cost: number | null;
  rank: number[];
}

/** A task: what it's doing or why it stopped (`title`), what that means and what to do about it. */
export interface EcsTask {
  id: string;
  cluster: string;
  definition: string;
  size: string;
  zone: string;
  title: string;
  tone: string;
  means: string;
  fix: string;
  said: string;
  exits: string[];
  containers: string[];
  is_stopped: boolean;
  started: string | null;
  stopped: string | null;
  seconds: number | null;
}

export interface EcsListing {
  region: string;
  steps: EcsListStep[];
  days: number;
  until: string | null;
  clusters: string[];
  services: ListedService[];
  lone_tasks: EcsTask[];
  notes: { level: string; message: string; parts: Part[] }[];
  metrics_read: number;
  read_cost: number;
  read_at: string;
}

export interface EcsServiceInfo {
  ref: string;
  name: string;
  cluster: string;
  region: string;
  arn: string;
  launch: string;
  size: string;
  arch: string;
  definition: string;
  created: string | null;
  is_daemon: boolean;
  target_groups: number;
  has_circuit_breaker: boolean;
  rolls_back: boolean;
  subnets: string[];
  security_groups: string[];
  has_public_ip: boolean;
  network_mode: string;
  task_role: string;
  execution_role: string;
  log_groups: string[];
}

/** An hour's CPU and memory, the average and the highest, in percent of what a task has. */
export interface UsagePoint {
  time: string;
  cpu: number | null;
  cpu_most: number | null;
  memory: number | null;
  memory_most: number | null;
}

export interface EcsDeployment {
  id: string;
  definition: string;
  status: string;
  tone: string;
  is_newest: boolean;
  running: number;
  desired: number;
  failed: number;
  reason: string;
  created: string | null;
}

export interface EcsEvent {
  time: string;
  kind: string;
  tone: string;
  says: string;
}

export interface EcsContainer {
  name: string;
  image: string;
  size: string;
  essential: boolean;
  log_group: string;
  log_driver: string;
  has_health_check: boolean;
  ports: number[];
  env_names: string[];
  secret_names: string[];
}

export interface EcsPage {
  service: EcsServiceInfo;
  days: number;
  until?: string | null;
  read_at: string;
  verdict: { headline: string; detail: string; tone: string };
  numbers: {
    running: number;
    desired: number;
    failed: number;
    cpu_peak: number | null;
    memory_peak: number | null;
    monthly: number | null;
  };
  usage: UsagePoint[];
  deployments: EcsDeployment[];
  findings: PageFinding[];
  passing: string[];
  tasks: EcsTask[];
  events: EcsEvent[];
  containers: EcsContainer[];
  cost: { label: string; monthly: number; basis: string }[];
  cost_note: string;
  notes: string[];
  /** What Nim answers when asked; empty when nothing's wrong. */
  answers: NimAnswer[];
}

export interface TaskLog {
  container: string;
  containers: string[];
  group: string;
  stream: string;
  lines: WrittenLine[];
  missing: string;
}
