/**
 * What SageMaker's "This machine" page reads (server/machine_pages.py, GET /api/sagemaker_env/machine) and what its
 * live stream sends every few seconds (GET /api/live/sagemaker_env/machine, a `MachineSample` each time). Times are
 * ISO UTC, shares 0 to 1, sizes bytes.
 */

import type { PageFinding } from "./errors";

export interface MachineWhere {
  kind: string;
  label: string;
  instance_type: string;
  size: string;
  region: string;
  domain: string;
  user: string;
}

export interface MachineVerdict {
  headline: string;
  detail: string;
  tone: string;
  parts: string[];
}

export interface MachineCost {
  hourly: number | null;
  since_start: number | null;
  running_seconds: number | null;
  rough: boolean;
  month_if_on: number | null;
  storage_month: number | null;
  idle: string;
  idle_minutes: number | null;
  idle_source: string;
}

export type DiskPartKind = "folder" | "clearable" | "elsewhere" | "free";

export interface DiskPart {
  name: string;
  size: number;
  kind: DiskPartKind;
}

export interface ClearablePart {
  what: string;
  size: number;
  why: string;
  command: string;
}

export interface MachineDisk {
  path: string;
  label: string;
  note: string;
  total: number;
  used: number;
  free: number;
  parts: DiskPart[];
  clearable: ClearablePart[];
  truncated: boolean;
}

export interface MachinePython {
  version: string;
  executable: string;
  packages: Record<string, string>;
  environments: number;
}

export interface MachinePoint {
  at: string;
  cpu: number | null;
  memory: number | null;
  gpu: number | null;
  busiest: string;
}

export interface LiveProcess {
  pid: number;
  name: string;
  command: string;
  kind: string;
  memory: number;
  cpu: number | null;
  notebook: string;
  kernel_name: string;
  is_kernel: boolean;
  is_this_server: boolean;
  state: string;
  busy_since: string | null;
  last_activity: string | null;
  forgotten: boolean;
}

export interface LiveGpu {
  name: string;
  busy: number | null;
  memory_used: number | null;
  memory_total: number | null;
}

export interface LiveDisk {
  path: string;
  label: string;
  note: string;
  total: number;
  used: number;
  free: number;
}

export interface MachineNow {
  read_at: string;
  cpu: number | null;
  load: number[];
  cpus: number;
  memory_used: number | null;
  memory_total: number | null;
  swap_used: number | null;
  swap_total: number | null;
  gpus: LiveGpu[];
  disks: LiveDisk[];
  processes: LiveProcess[];
  kernels: number;
  kernels_busy: number;
  kernels_memory: number;
  booted: string | null;
  sessions_error: string;
  errors: Record<string, string>;
}

export interface MachinePage {
  where: MachineWhere;
  verdict: MachineVerdict;
  passing: string[];
  findings: PageFinding[];
  cost: MachineCost;
  disk: MachineDisk | null;
  python: MachinePython;
  now: MachineNow;
  history: MachinePoint[];
  history_seconds: number;
  watch_seconds: number;
  read_at: string;
  errors: Record<string, string>;
}

/** One message of the live stream: the machine now and its newest point on the chart. */
export interface MachineSample {
  read_at: string;
  now: MachineNow;
  point: MachinePoint | null;
}
