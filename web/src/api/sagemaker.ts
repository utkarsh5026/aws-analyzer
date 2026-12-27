/**
 * What SageMaker's "This machine" page reads (server/machine_pages.py, GET /api/sagemaker_env/machine) and what its
 * live stream sends every few seconds (GET /api/live/sagemaker_env/machine, a `MachineSample` each time). Times are
 * ISO UTC, shares 0 to 1, sizes bytes. Then SageMaker's other tabs and a training job's page
 * (server/sagemaker_pages.py).
 */

import type { NimAnswer } from "../lib/nimAnswers";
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
  /** The notebook's own settings, (label, value). */
  settings: [string, string][];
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

/** A tab's answer in one sentence, the numbers behind it, and its tone ('bad', 'warn', 'ok' or ''). */
export interface TabVerdict {
  headline: string;
  detail: string;
  tone: string;
}

export interface DiskTile {
  label: string;
  /** The folder to measure when it's opened, '' for what isn't one. */
  path: string;
  size: number;
  kind: "folder" | "files" | "clearable";
}

export interface BigFile {
  path: string;
  size: number;
  modified: string | null;
  is_stale: boolean;
  move: string;
}

/** The Disk tab (GET /api/sagemaker_env/disk). */
export interface DiskPage {
  verdict: TabVerdict;
  /** What Nim can say when asked. */
  answers: NimAnswer[];
  path: string;
  home: string;
  label: string;
  note: string;
  total: number | null;
  used: number | null;
  free: number | null;
  is_elastic: boolean;
  measured: number;
  files_counted: number;
  truncated: boolean;
  tiles: DiskTile[];
  clearable: ClearablePart[];
  clearable_size: number;
  largest: BigFile[];
  stale: number;
  stale_size: number;
  stale_here_month: number;
  stale_s3_month: number;
  bigger: { size_gb: number; extra_month: number; command: string } | null;
  read_at: string;
}

/** A kernel in Jupyter's menu beside the environment it starts; either is null when it has no other half. */
export interface EnvPair {
  kernel: { name: string; display: string; is_broken: boolean } | null;
  env: {
    name: string;
    python: string;
    kind: string;
    path: string;
    made: string | null;
    is_this: boolean;
    is_lost: boolean;
  } | null;
  kept: boolean | null;
  missing: string;
}

export interface EnvFix {
  title: string;
  why: string;
  command: string;
  where: "cell" | "terminal";
}

/** The Environments tab (GET /api/sagemaker_env/envs). */
export interface EnvsPage {
  verdict: TabVerdict;
  python: string;
  executable: string;
  environments: number;
  kernels: number;
  lost: number;
  broken: number;
  tools: string[];
  folder: string;
  folder_kept: boolean | null;
  pairs: EnvPair[];
  fixes: EnvFix[];
  kept_disk: string;
  reset_disk: string;
  reset_when: string;
  notes: string[];
  read_at: string;
}

/** Something SageMaker bills by the hour right now. */
export interface BilledThing {
  key: string;
  title: string;
  name: string;
  kind: string;
  what: string;
  status: string;
  instances: string;
  hourly: number | null;
  /** If left on; null for a job, which ends by itself. */
  monthly: number | null;
  since: string | null;
  stops: string;
  is_forgotten: boolean;
  is_this: boolean;
  note: string;
  stop: string;
  after: string;
  /** What its settings are read by (GET /api/sagemaker_env/notebook?name=), '' for what has none. */
  lookup: string;
}

export interface StoppedDisk {
  name: string;
  since: string | null;
  volume_gb: number | null;
  monthly: number;
  delete: string;
}

export interface BillingTotals {
  running: number;
  kinds: string;
  hourly: number;
  monthly: number;
  forgotten: number;
  forgotten_hourly: number;
  forgotten_monthly: number;
  stopped: number;
  stopped_monthly: number;
  unpriced: number;
}

/** The Running now tab (GET /api/sagemaker_env/running). */
export interface RunningPage {
  verdict: TabVerdict;
  /** What Nim can say when asked. */
  answers: NimAnswer[];
  region: string;
  days: number;
  until?: string | null;
  running: BilledThing[];
  stopped: StoppedDisk[];
  totals: BillingTotals | null;
  notes: string[];
  read_at: string;
}

/** One notebook's settings (GET /api/sagemaker_env/notebook?name=). */
export interface NotebookSettings {
  name: string;
  settings: [string, string][];
  notes: string[];
}

export interface JobLine {
  name: string;
  status: string;
  tone: string;
  created: string | null;
  started: string | null;
  ended: string | null;
  seconds: number | null;
  instances: string;
  cost: number | null;
  /** Why it failed in a few words ('GPU out of memory'), '' when it didn't. */
  kind: string;
  reason: string;
  advice: string;
  never_started: boolean;
  metrics: [string, number][];
}

/** The Training jobs tab (GET /api/sagemaker_env/training). */
export interface TrainingPage {
  verdict: TabVerdict;
  /** What Nim can say when asked. */
  answers: NimAnswer[];
  region: string;
  since: string | null;
  until: string;
  jobs: JobLine[];
  totals: { jobs: number; failed: number; running: number; finished: number; cost: number; unpriced: number };
  cut_short: boolean;
  limit: number;
  notes: string[];
  read_at: string;
}

export interface JobPhase {
  name: string;
  seconds: number;
  is_billed: boolean;
}

export interface BrokeAt {
  host: string;
  lines: string[];
  file: string;
  line: number;
}

export interface HostStory {
  host: string;
  rows: { when: string | null; text: string; is_error: boolean }[];
  has_error: boolean;
  cut_short: boolean;
}

/** A training job's own page (GET /api/sagemaker_env/job?name=). */
export interface JobPage {
  name: string;
  verdict: TabVerdict;
  /** What Nim can say when asked. */
  answers: NimAnswer[];
  job: JobLine;
  phases: JobPhase[];
  broke: BrokeAt | null;
  steps: string[];
  steps_note: string;
  hosts: HostStory[];
  facts: [string, string][];
  inputs: [string, string][];
  outputs: [string, string][];
  hyperparameters: [string, string][];
  failure: string;
  notes: string[];
  read_at: string;
}

export interface EndpointLine {
  name: string;
  status: string;
  state: string;
  tone: string;
  instances: string;
  created: string | null;
  monthly: number | null;
  is_serverless: boolean;
  requests: number | null;
  failed: number | null;
  failed_share: number;
  last_called: string | null;
  daily: { day: string; count: number }[];
  can_go: boolean;
  delete: string;
  bring_back: string;
}

/** The Endpoints tab (GET /api/sagemaker_env/endpoints). */
export interface EndpointsPage {
  verdict: TabVerdict;
  /** What Nim can say when asked. */
  answers: NimAnswer[];
  region: string;
  days: number;
  until?: string | null;
  endpoints: EndpointLine[];
  totals: {
    endpoints: number;
    monthly: number;
    idle: number;
    idle_monthly: number;
    requests: number;
    failed: number;
    unpriced: number;
  } | null;
  notes: string[];
  read_at: string;
}

export interface RunMark {
  name: string;
  arn: string;
  status: string;
  tone: string;
  started: string | null;
}

export interface PipelineLine {
  name: string;
  description: string;
  status: string;
  tone: string;
  last_run: string | null;
  streak: number;
  reason: string;
  runs: RunMark[];
}

/** The Pipelines tab (GET /api/sagemaker_env/pipelines). */
export interface PipelinesPage {
  verdict: TabVerdict;
  region: string;
  pipelines: PipelineLine[];
  notes: string[];
  read_at: string;
}

export interface StepBox {
  name: string;
  type: string;
  status: string;
  tone: string;
  x: number;
  y: number;
  seconds: number | null;
  /** Where it falls in the run, 0 to 1; null for a step that never ran. */
  start: number | null;
  width: number | null;
  is_cached: boolean;
  attempts: number;
  branch: string;
  job_kind: string;
  job: string;
  reason: string;
  look: string;
}

export interface RunStory {
  name: string;
  arn: string;
  status: string;
  tone: string;
  started: string | null;
  seconds: number | null;
  summary: string;
  steps: StepBox[];
  edges: { source: string; target: string; label: string }[];
  width: number;
  height: number;
  box_width: number;
  box_height: number;
  retry: string;
}

/** One run of a pipeline (GET /api/sagemaker_env/run?pipeline=&run=). */
export interface RunPage {
  pipeline: string;
  run: RunStory;
  runs: RunMark[];
  notes: string[];
  read_at: string;
}

export interface AccessMoment {
  when: string;
  who: string;
  action: string;
  notebook: string;
  ip: string;
  refused: string;
  is_root: boolean;
}

export interface AccessLane {
  who: string;
  is_root: boolean;
  sign_ins: number;
  refused: number;
  ips: string[];
  moments: AccessMoment[];
}

/** The Who got in tab (GET /api/sagemaker_env/access). */
export interface AccessPage {
  verdict: TabVerdict;
  region: string;
  since: string;
  until: string;
  asked_days: number;
  /** The last day asked for, null for a window up to now. */
  last_day: string | null;
  lanes: AccessLane[];
  totals: {
    sign_ins: number;
    people: number;
    refused: number;
    refused_who: string;
    root: number;
    root_last: string | null;
    addresses: number;
    addresses_once: number;
  } | null;
  cut_short: boolean;
  limit: number;
  lookup_who: string;
  lookup: string;
  notes: string[];
  read_at: string;
}
