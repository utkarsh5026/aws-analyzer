/** Whether a job would be allowed, asked before it starts, as the server sends it (_kit/preflight.py). */

import { api } from "./client";

export interface PermissionCheck {
  /** The permission, as IAM names it: 's3:PutObject'. */
  action: string;
  /** What it's for: 'put the files there'. */
  purpose: string;
  decision: "allowed" | "denied" | "unknown";
  why: string;
  /** The ARN a policy would name. */
  grant: string;
  is_fixable: boolean;
  /** Whether the job can't go without it. */
  is_essential: boolean;
}

export interface Preflight {
  state: "ready" | "blocked" | "unsure";
  /** Who AWS would refuse: 'the role notebook-role', '' when it isn't known. */
  who: string;
  account: string;
  /** What stops the job first. */
  checks: PermissionCheck[];
  /** Why something couldn't be checked, '' when all was. */
  problem: string;
  /** The IAM policy that adds what's missing, as JSON, '' when none would help. */
  policy: string;
  /** '' when it's about you; else the part of the job a role, `who`, does by itself: 'the sync'. */
  runs: string;
}

/** Whether a job would be allowed from start to end: you, who start it, and the role that does the work, if any. */
export interface JobAccess {
  state: Preflight["state"];
  parts: Preflight[];
}

/** How long a job waits for its check: where IAM can't be reached, it goes ahead rather than hang. */
export const CHECK_MOST_MS = 8000;

/** Whether a job would be allowed, or null when that can't be told in time: AWS then says so itself. */
export async function jobAccess(address: string): Promise<JobAccess | null> {
  const tooLong = new Promise<null>((resolve) => window.setTimeout(() => resolve(null), CHECK_MOST_MS));
  return Promise.race([api<JobAccess>(address).catch(() => null), tooLong]);
}
