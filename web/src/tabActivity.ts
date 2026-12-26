/**
 * What the tabs know about the commands they show, as a code editor's tabs do: a command that finishes or fails while
 * you're on another tab marks its tab (a dot until you open it) and raises a notice with a button to it; the page's
 * title counts the tabs waiting to be looked at. Tabs still running, or holding a result not looked at, are never
 * closed to make room for a new one.
 */

import { effect, signal } from "@preact/signals";
import { type TrackedJob, trackedJobs } from "./jobs";
import { jobOfTab, tabShowing, type Unseen } from "./lib/tabStatus";
import { commandNotification, keepCommand } from "./notifications";
import { hash, keepTabsWhen, tabs } from "./state";

/** How long a notice stays. */
export const NOTICE_SECONDS = 8;
const MOST_NOTICES = 3;

/** A command that finished while its tab wasn't the one shown. */
export interface Notice {
  id: number;
  service: string;
  call: string;
  /** The tab that shows it, or the job's own address when no tab does any more. */
  target: string;
  state: Unseen;
  seconds: number;
  /** What the notification centre keeps it as. */
  kept: string;
}

/** The tabs holding a result not looked at yet, by their address. */
export const unseen = signal<Map<string, Unseen>>(new Map());

/** The notices showing, newest first. */
export const notices = signal<Notice[]>([]);

/** The page tab each report was last drawn on (ReportTab), by the command's address its job runs under. */
export const pagesOfReports = new Map<string, string>();

let nextNotice = 0;
const lastStates = new Map<string, TrackedJob["state"]>();

/** Takes a notice away. */
export function dismissNotice(id: number) {
  notices.value = notices.value.filter((notice) => notice.id !== id);
}

function raise(notice: Omit<Notice, "id">) {
  const id = ++nextNotice;
  notices.value = [{ ...notice, id }, ...notices.value].slice(0, MOST_NOTICES);
  setTimeout(() => dismissNotice(id), NOTICE_SECONDS * 1000);
}

function markUnseen(target: string, state: Unseen) {
  const next = new Map(unseen.value);
  next.set(target, state);
  unseen.value = next;
}

/** A job that stopped running: done or failed, and not on the tab shown, marks its tab and raises a notice, but for one
 *  the server tells about itself. */
function jobEnded(job: TrackedJob) {
  if (job.is_errand || (job.state !== "done" && job.state !== "failed")) return;
  const page = pagesOfReports.get(job.target);
  const tab = tabShowing(job.target, tabs.value.hashes) ?? (page ? tabShowing(page, tabs.value.hashes) : undefined);
  if (tab === hash.value) return;
  const state: Unseen = job.state === "done" ? "ready" : "failed";
  if (tab) markUnseen(tab, state);
  const { service, call, seconds } = job;
  const target = tab ?? job.target;
  raise({ service, call, target, state, seconds, kept: commandNotification(job.id) });
  keepCommand({ job: job.id, service, call, href: target, seconds, is_failed: state === "failed" });
}

/** Whether a tab must stay when room is made: its job is running, or its result hasn't been looked at. */
function isKept(target: string): boolean {
  return unseen.value.has(target) || jobOfTab(target, trackedJobs.value)?.state === "running";
}

effect(() => {
  for (const job of trackedJobs.value) {
    const before = lastStates.get(job.id);
    lastStates.set(job.id, job.state);
    if (before === "running" && job.state !== "running") jobEnded(job);
  }
});

effect(() => {
  const shown = hash.value;
  const open = new Set(tabs.value.hashes);
  const current = unseen.peek();
  const stale = [...current.keys()].filter((target) => target === shown || !open.has(target));
  if (notices.peek().some((notice) => notice.target === shown)) {
    notices.value = notices.peek().filter((notice) => notice.target !== shown);
  }
  if (!stale.length) return;
  const next = new Map(current);
  for (const target of stale) next.delete(target);
  unseen.value = next;
});

keepTabsWhen(isKept);
