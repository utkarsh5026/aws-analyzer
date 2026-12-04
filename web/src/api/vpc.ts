/**
 * The VPC's Can it connect? page as the server sends it (server/vpc_pages.py): whether something in a VPC reaches a
 * destination, the path out of each of its subnets step by step, the commands that fix it, and what it can start
 * from.
 */

import type { PageFinding } from "./errors";

export type StepVerdict = "ok" | "blocked" | "unknown";

export interface ReachStep {
  kind: string;
  resource: string;
  verdict: StepVerdict;
  says: string;
  fix: string;
}

export interface ReachPath {
  subnet_id: string;
  subnet_name: string;
  zone: string;
  verdict: StepVerdict;
  via: string;
  steps: ReachStep[];
}

export type ReachAnswer = "yes" | "no" | "partly" | "unknown";

export interface ReachPage {
  source_label: string;
  source_kind: string;
  vpc_id: string;
  destination: string;
  port: number;
  answer: ReachAnswer;
  headline: string;
  detail: string;
  tone: string;
  paths: ReachPath[];
  fixes: string[];
  findings: PageFinding[];
  errors: Record<string, string>;
  call: string;
}

export interface SourceChoice {
  kind: string;
  name: string;
  ref: string;
}

export interface SourcesPage {
  sources: SourceChoice[];
  errors: Record<string, string>;
}

/** GET /api/vpc/reach: whether `source` reaches `to`. */
export function reachAddress(source: string, to: string): string {
  return `api/vpc/reach?${new URLSearchParams({ source, to }).toString()}`;
}

export const SOURCES_ADDRESS = "api/vpc/sources";
