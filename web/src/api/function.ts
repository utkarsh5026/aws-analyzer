/**
 * What a Lambda function's Overview tab reads (server/lambda_pages.py): GET /api/lambda_functions/functions/<name>,
 * the function's settings, how it's wired, what its numbers say, CloudWatch's days, its cost and its findings. Times
 * are ISO UTC. Only the fields the tab uses are typed.
 */

import type { Part } from "../blocks/types";
import type { NimAnswer } from "../lib/nimAnswers";
import type { PageFinding, PublishedVersion } from "./errors";

/** One box of the Wired to diagram (lambda_functions' WireNode). */
export interface WireNode {
  kind: string;
  name: string;
  detail: string;
  /** 'bad' a link that clashes with the function's settings, 'warn' something to look at, '' fine. */
  tone: string;
  /** The ARN or name it stands for, for a link to its page. */
  arn: string;
  /** Why the link clashes, and the fix, for a 'bad' one. */
  why: string;
  fix: string;
  why_parts: Part[];
  fix_parts: Part[];
}

/** What calls the function, the function, and where its results, failed events and logs go. */
export interface Wiring {
  inputs: WireNode[];
  name: string;
  runs: string;
  outputs: WireNode[];
  empty: string;
  clashes: string[];
}

/** What the function's numbers say, which the cards are toned by. */
export interface HealthMarks {
  errors_level: string;
  near_timeout: boolean;
  caller_gives_up: boolean;
  is_public: boolean;
}

/** One way something connected to the function limits it. */
export interface ConnectionLimit {
  caller: string;
  limit: string;
  setting: string;
  effect: string;
  tone: string;
  fix: string;
}

/** CloudWatch's numbers for one day. */
export interface DayUsage {
  start: string;
  invocations: number;
  errors: number;
  throttles: number;
  duration_sum: number;
  duration_max: number | null;
}

/** CloudWatch's numbers over the page's days. */
export interface FunctionMetrics {
  invocations: number;
  errors: number;
  throttles: number;
  duration_sum: number;
  duration_max: number | null;
  period: number;
  daily: DayUsage[];
}

/** The function's own settings, as far as the tab shows them. */
export interface FunctionSettings {
  name: string;
  arn: string;
  description: string;
  runtime: string;
  memory: number;
  timeout: number;
  architecture: string;
  last_modified: string | null;
  /** The VPC it runs in, or null outside one. */
  vpc_id?: string | null;
}

/** How one part of the monthly cost was worked out: what was measured, the price, the sum, and what it came to. */
export interface CostWorking {
  part: string;
  measured: string;
  price: string;
  sum: string;
  cost: number;
}

/** The Overview's first sentence, the numbers behind it, and its tone ('bad', 'warn', 'ok' or ''). */
export interface OverviewVerdict {
  headline: string;
  detail: string;
  tone: string;
}

/** The last change, as the chart marks it: when, the share failing before and since (0 to 1), and if it got worse. */
export interface LastChange {
  changed: string;
  rate_before: number;
  rate_after: number;
  days_before: number;
  worse: boolean;
}

/** One setting on the Settings tab (lambda_functions/analysis/settings.py's SettingRow). */
export interface SettingRow {
  key: string;
  label: string;
  value: string;
  means: string;
  means_parts: Part[];
  /** Whether the value is a name or ARN, shown in a code face. */
  is_code: boolean;
  /** 'bad' or 'warn' when a finding is about it, else ''. */
  tone: string;
  /** The problem in a few words, for the verdict. */
  problem: string;
  /** The command that changes it, whole, to copy. */
  command: string;
  items: string[];
  chips: string[];
  /** The chips a finding is about (a name that looks like a secret). */
  marked: string[];
  /** The page's tab that shows more, and what its link says. */
  tab: string;
  link: string;
  /** How full a setting with a limit is (the environment's 4 KB), or null. */
  meter: SettingMeter | null;
}

/** How full a setting with a limit is: the share used, 0 to 1, how it reads ('1.1 KB of 4 KB'), 'warn' near full. */
export interface SettingMeter {
  share: number;
  label: string;
  tone: string;
}

/** A group of settings ('Network'). */
export interface SettingGroup {
  key: string;
  title: string;
  rows: SettingRow[];
}

/** The Settings tab: how many settings are worth changing and why, what the function is, and the groups. */
export interface SettingsPage {
  verdict: OverviewVerdict;
  groups: SettingGroup[];
}

/** A function's page as the server answers it. */
export interface FunctionPage {
  function: FunctionSettings;
  runtime: { label: string; tone: string; state: string };
  detail: { versions: PublishedVersion[]; triggers: unknown[] };
  wiring: Wiring;
  marks: HealthMarks;
  limits: ConnectionLimit[];
  metrics: FunctionMetrics | null;
  monthly_cost: Record<string, number>;
  cost_workings: CostWorking[];
  /** Whose prices the costs are worked out with: 'us-east-1 list prices' or 'your prices'. */
  prices: string;
  findings: PageFinding[];
  days: number;
  until?: string | null;
  read_at: string;
  verdict: OverviewVerdict;
  change: LastChange | null;
  /** The checks it passed, a few words each. */
  passing: string[];
  settings: SettingsPage;
  /** The Cost tab's first sentence: what it costs a month and the part that's most of it; null with no numbers. */
  cost_verdict: OverviewVerdict | null;
  /** What Nim can answer beside the verdict while its calls fail: whether it's serious. */
  answers: NimAnswer[];
  errors: Record<string, string>;
}

/** One of a function's subnets and its way out (lambda_functions/analysis/network.py's SubnetPath). */
export interface SubnetPath {
  subnet: string;
  zone: string;
  free_ips: number | null;
  route_table: string;
  way_out: string;
  state: "ok" | "broken" | "costly" | "private" | "unknown";
  tone: string;
  says: string;
  fix: string;
}

/** A function's network checked: each subnet's way out, what it reaches privately and its security groups' HTTPS. */
export interface NetworkCheck {
  vpc_id: string;
  verdict: OverviewVerdict;
  subnets: SubnetPath[];
  endpoints: string[];
  https: "anywhere" | "limited" | "none";
  egress: string;
  egress_tone: string;
  egress_fix: string;
  zones: number;
  errors: Record<string, string>;
}

/** GET .../functions/<name>/network: the check, or null for a function outside a VPC. */
export interface NetworkPage {
  name: string;
  in_vpc: boolean;
  check: NetworkCheck | null;
  read_at: string;
}

/** What AWS Compute Optimizer suggests for a function's memory, in words; `size` is one worth trying, or null. */
export interface SuggestionWords {
  headline: string;
  detail: string;
  tone: string;
  size: number | null;
}

/** GET .../functions/<name>/suggestion: the suggestion in words, or why there's none (`note`). */
export interface SuggestionPage {
  name: string;
  current_mb: number;
  words: SuggestionWords | null;
  note: string;
  note_parts: Part[];
  read_at: string;
}
