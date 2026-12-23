/**
 * What a tab says about the command it shows, from the jobs the page follows: still running (with how far, when the
 * total is known), finished or failed while you were on another tab, or nothing to say. Pure, so Vitest checks it.
 */

import type { JobState, Progress } from "../api/types";
import { progressShare } from "./progress";
import { isSameRoute } from "./route";

/** A job as the tabs need it. */
export interface JobAt {
  target: string;
  state: JobState;
  progress: Progress | null;
}

/** What a tab shows: 'running' (share 0 to 1, or null when the total isn't known), 'ready', 'failed' or 'quiet'. */
export interface TabStatus {
  kind: "running" | "ready" | "failed" | "quiet";
  share: number | null;
}

/** What a tab whose result arrived unseen holds: a result to look at, or a failure. */
export type Unseen = "ready" | "failed";

const QUIET: TabStatus = { kind: "quiet", share: null };

/** The newest job a tab shows, if any (jobs come newest first). */
export function jobOfTab<T extends JobAt>(hash: string, jobs: T[]): T | undefined {
  return jobs.find((job) => isSameRoute(job.target, hash));
}

/** A tab's status: its job while that runs, else what arrived while it wasn't looked at. */
export function tabStatus(hash: string, jobs: JobAt[], unseen: Map<string, Unseen>): TabStatus {
  const job = jobOfTab(hash, jobs);
  if (job?.state === "running") return { kind: "running", share: job.progress ? progressShare(job.progress) : null };
  const arrived = unseen.get(hash);
  return arrived ? { kind: arrived, share: null } : QUIET;
}

/** The tab, of those given, that shows a job's address, if any. */
export function tabShowing(target: string, hashes: string[]): string | undefined {
  return hashes.find((hash) => isSameRoute(hash, target));
}

/** '(2) ' before the page's title while two things wait: a tab's result not looked at, a watched thing in trouble. */
export function titleCount(waiting: number): string {
  return waiting > 0 ? `(${waiting}) ` : "";
}
