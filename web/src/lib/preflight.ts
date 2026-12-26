/** What the check before a job says, in words (pure): its headline and the message for whoever can add what's missing. */

import type { PermissionCheck, Preflight } from "../api/preflight";

function permissions(amount: number): string {
  return `${amount} permission${amount === 1 ? "" : "s"}`;
}

/** The permissions that stop the job or may, in their order, and those that don't. */
export function sorted(access: Preflight): { open: PermissionCheck[]; allowed: PermissionCheck[] } {
  return {
    open: access.checks.filter((check) => check.decision !== "allowed"),
    allowed: access.checks.filter((check) => check.decision === "allowed"),
  };
}

export function checkHeadline(access: Preflight, verb: string): string {
  const all = access.checks.length;
  if (access.state === "ready") return `You have the ${all === 1 ? "permission" : permissions(all)} this needs`;
  if (access.state === "blocked") {
    const refused = access.checks.filter((check) => check.decision === "denied" && check.is_essential).length;
    if (all === 1) return `${verb} not started: the permission it needs is missing`;
    return `${verb} not started: ${refused} of the ${permissions(all)} it needs ${refused === 1 ? "is" : "are"} missing`;
  }
  const open = sorted(access).open.length;
  if (!open || open === all) return "Couldn't check every permission";
  return `${permissions(open)} of ${all} may be missing`;
}

/** What it means for the job, under the headline. */
export function checkMeaning(access: Preflight): string {
  if (access.state === "ready") return "";
  if (access.state === "blocked") {
    return "It would stop part way, so nothing was sent. Add what's missing, then check again.";
  }
  return "You can start it, but AWS may refuse it part way. Files already sent would stay.";
}

/** A message for whoever manages the AWS account, with the policy in it. */
export function adminMessage(access: Preflight): string {
  const account = access.account ? ` in AWS account ${access.account}` : "";
  return `Hi, could you add this IAM policy to ${access.who || "my AWS role"}${account}?\n\n${access.policy}\n`;
}
