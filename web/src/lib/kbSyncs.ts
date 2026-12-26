/** How a knowledge base's syncs read on its Syncs tab (pure): when one started, what it did, and what to press next. */

import type { KbSyncsPage, ListedSync, SyncPlan, SyncStep } from "../api/kb";
import type { KbLink } from "./kbOverview";
import { FILES_TAB, kbPage } from "./kbPages";

/** '1 Dec, 09:30' in UTC, '' for a sync with no start. */
export function syncStarted(sync: Pick<ListedSync, "started">): string {
  if (!sync.started) return "";
  return new Date(sync.started).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  });
}

/** What a sync did to the index: '3 added, 1 changed, 2 failed', 'nothing had changed' for one that did nothing. */
export function syncEffect(sync: Pick<ListedSync, "new" | "modified" | "deleted" | "failed" | "status">): string {
  const parts: [number, string][] = [
    [sync.new, "added"],
    [sync.modified, "changed"],
    [sync.deleted, "deleted"],
    [sync.failed, "failed"],
  ];
  const said = parts.filter(([count]) => count).map(([count, what]) => `${count.toLocaleString("en-US")} ${what}`);
  if (said.length) return said.join(", ");
  return sync.status === "COMPLETE" ? "nothing had changed" : "nothing indexed";
}

/** Whether some data source's newest sync left files out. */
function hasLeftOut(history: Pick<ListedSync, "data_source" | "failed">[]): boolean {
  const seen = new Set<string>();
  for (const sync of history) {
    if (!seen.has(sync.data_source) && sync.failed) return true;
    seen.add(sync.data_source);
  }
  return false;
}

/** The verdict's button: the files that failed when a last sync left some out, else the files that wait. */
export function syncsVerdictLinks(page: Pick<KbSyncsPage, "history" | "waiting">, name: string): KbLink[] {
  if (hasLeftOut(page.history)) {
    return [{ label: "Failed files", href: kbPage(name, FILES_TAB, { state: "failed" }), isPrimary: true }];
  }
  return page.waiting ? [{ label: "Files to sync", href: kbPage(name, FILES_TAB), isPrimary: true }] : [];
}

/** '37 of 44 files synced', or that the files can't be listed. */
export function syncedWords(plan: SyncPlan | null): string {
  if (!plan) return "Bedrock keeps no list of its files";
  if (!plan.total) return "no files";
  const least = plan.is_partial ? "at least " : "";
  return `${plan.current.toLocaleString("en-US")} of ${least}${plan.total.toLocaleString("en-US")} files synced`;
}

/** What the next sync has to do: 'The next sync adds 1, updates 1, removes 1 and tries 2 that failed again.' */
export function planWords(plan: SyncPlan | null): string {
  if (!plan) return "Only a sync can tell what changed there.";
  const parts: [number, string][] = [
    [plan.new, `adds ${plan.new.toLocaleString("en-US")}`],
    [plan.changed, `updates ${plan.changed.toLocaleString("en-US")}`],
    [plan.deleted, `removes ${plan.deleted.toLocaleString("en-US")}`],
    [plan.failed, `tries ${plan.failed.toLocaleString("en-US")} that failed again`],
  ];
  const said = parts.filter(([count]) => count).map(([, words]) => words);
  const unread = plan.unread ? ` ${plan.unread.toLocaleString("en-US")} can't be read by Bedrock.` : "";
  const partly = plan.is_partial ? " Not every file could be read, so there may be more." : "";
  if (!said.length) return `Nothing is waiting for a sync.${unread}${partly}`;
  const last = said.pop();
  return `The next sync ${said.length ? `${said.join(", ")} and ` : ""}${last}.${unread}${partly}`;
}

/** What a sync has counted so far, each with its label. */
export function syncCounts(
  sync: Pick<ListedSync, "scanned" | "new" | "modified" | "deleted" | "failed">,
): [string, number][] {
  return [
    ["Looked at", sync.scanned],
    ["Added", sync.new],
    ["Updated", sync.modified],
    ["Removed", sync.deleted],
    ["Failed", sync.failed],
  ];
}

/** The data sources that need a sync or are syncing, and those already shown, so a sync's result stays on screen. */
export function stepsShown(steps: SyncStep[], seen: ReadonlySet<string>): SyncStep[] {
  return steps.filter((step) => step.needs_sync || step.running || seen.has(step.data_source_id));
}

const SOON_MS = 2 * 60 * 1000;
const FOLLOW_SOON_MS = 3000;
const FOLLOW_LATER_MS = 10_000;

/** How long to wait before asking how a sync stands again: often at first, less once it has been going a while. */
export function followEvery(followedMs: number): number {
  return followedMs < SOON_MS ? FOLLOW_SOON_MS : FOLLOW_LATER_MS;
}
