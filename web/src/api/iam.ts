/** What the IAM pages read: the account's roles (server/iam_list.py), one role, what it uses and may do (iam_pages.py). */

import type { Part } from "../blocks/types";
import type { NimAnswer } from "../lib/nimAnswers";
import type { PageFinding } from "./errors";

export type RoleListStep = "list" | "policies";

/** One thing that can use a role: in words, what narrows it, and what that means. */
export interface Trusted {
  kind: string;
  name: string;
  words: string;
  only: string[];
  tone: string;
  means: string;
}

/** Who can get into a role at the widest: nobody, AWS services, people of the account, another account, anyone. */
export type Exposure = "nobody" | "services" | "people" | "outside" | "anyone";
/** How much a role can do at most: look or run, change, everything in a service, anything. */
export type Power = "look" | "change" | "service" | "anything";

/** How much a role may do in a service. */
export type ReachLevel = "read" | "use" | "change" | "everything";

export interface ListedReach {
  prefix: string;
  title: string;
  level: ReachLevel;
  is_everywhere: boolean;
}

export interface ListedRole {
  name: string;
  arn: string;
  path: string;
  /** Who looks after it: 'yours', 'sign-on' (IAM Identity Center made it) or 'aws' (a service did). */
  owner: string;
  trusted: Trusted[];
  can: string;
  reach: ListedReach[];
  exposure: Exposure;
  power: Power;
  policies: string[];
  status: string;
  tone: string;
  why: string;
  findings: PageFinding[];
  last_used: string | null;
  created: string | null;
  is_admin: boolean;
  is_unused: boolean;
  is_shared: boolean;
  is_partly_read: boolean;
  rank: number[];
}

export interface RoleListing {
  account: string;
  steps: RoleListStep[];
  roles: ListedRole[];
  notes: { level: string; message: string; parts: Part[] }[];
  read_at: string;
}

export interface ServiceReach {
  prefix: string;
  title: string;
  level: ReachLevel;
  where: string[];
  is_everywhere: boolean;
  actions: string[];
  resources: string[];
  only: string[];
  policies: string[];
  all_but: string[];
}

export interface RolePolicy {
  name: string;
  kind: string;
  arn: string;
  document: unknown;
}

export interface RoleInfo {
  name: string;
  arn: string;
  path: string;
  owner: string;
  description: string;
  created: string | null;
  last_used: string | null;
  last_used_region: string;
  max_session: number | null;
  boundary: string;
  tags: Record<string, string>;
  is_admin: boolean;
}

export interface RolePage {
  role: RoleInfo;
  read_at: string;
  status: { label: string; tone: string; why: string };
  verdict: { headline: string; detail: string; tone: string };
  trusted: Trusted[];
  can: string;
  reach: ServiceReach[];
  policies: RolePolicy[];
  trust_document: unknown;
  findings: PageFinding[];
  /** What Nim can say when asked. */
  answers: NimAnswer[];
  passing: string[];
  notes: string[];
}

export interface ServiceUse {
  prefix: string;
  name: string;
  last_used: string | null;
  region: string;
}

export interface RoleUsage {
  headline: string;
  detail: string;
  tone: string;
  used: ServiceUse[];
  unused: ServiceUse[];
  findings: PageFinding[];
}

/** The policy simulator's answer about one action: 'allowed', 'denied' or 'unknown'. */
export interface ActionCheck {
  action: string;
  decision: string;
  why: string;
  by: string[];
  allowed_on: string[];
}

export interface RoleCheck {
  resource: string;
  checks: ActionCheck[];
  policy: string;
  command: string;
  note: string;
}
