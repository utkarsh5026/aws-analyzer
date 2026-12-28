/**
 * How long Step Functions' pages show what they read before they read it again by themselves, and when two parts of a
 * page tell of the same execution differently. Pure, so Vitest checks it.
 */

import type { PageExecution } from "../api/stepfunctions";
import { STEPFUNCTIONS } from "./machinePage";

/** Everything the page reads of Step Functions, by the start of its address. */
export const STEPFUNCTIONS_READS = `api/${STEPFUNCTIONS}/`;

export const FRESH_FOR_MS = 60_000;

/** Whether what was read at `readAt` (an ISO time) is old enough to read again when it's shown. */
export function isOld(readAt: string, now: number): boolean {
  return now - Date.parse(readAt) > FRESH_FOR_MS;
}

/**
 * Names the disagreement when the list has an execution at another status than its own page does (it ended between
 * the two reads); '' when they agree. One that stays after a read is AWS's own lag, so each is worth one read only.
 */
export function disagreement(listed: PageExecution, opened: PageExecution | undefined): string {
  if (!opened || opened.arn !== listed.arn || opened.status === listed.status) return "";
  return `${listed.arn} ${listed.status} ${opened.status}`;
}
