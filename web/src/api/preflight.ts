/** Whether a job would be allowed, asked before it starts, as the server sends it (_kit/preflight.py). */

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
}
