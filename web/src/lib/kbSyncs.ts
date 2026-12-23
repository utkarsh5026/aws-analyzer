/** How a knowledge base's syncs read on its Syncs tab (pure): when one started, what it did, and what to press next. */

import type { KbSyncsPage, ListedSync } from "../api/kb";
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
