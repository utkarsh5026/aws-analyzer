/**
 * Old versions of files on a line of time, and what a rule that keeps some of them would free, worked out in the page
 * while its cut-off is dragged: the same sums as retention_effect() in s3/analysis/retention.py. Pure.
 */

import type { KeptVersion, KeyHistory, OldAge } from "../api/s3looks";

const DAY_MS = 86_400_000;
const SMALLEST_DOT = 3;
const LARGEST_DOT = 9;
/** The server counts the versions with this many newer ones, or more, together. */
export const MOST_KEPT = 10;

export interface Retention {
  /** Old versions are deleted this many days after they were replaced ... */
  days: number;
  /** ... but for this many of each file's newest old versions. */
  keep: number;
}

export interface Freed {
  files: number;
  size: number;
  cost: number;
}

/** What the rule would delete today. */
export function freedBy(ages: OldAge[], rule: Retention): Freed {
  const freed = { files: 0, size: 0, cost: 0 };
  for (const [days, newer, files, size, cost] of ages) {
    if (days < rule.days || newer < rule.keep) continue;
    freed.files += files;
    freed.size += size;
    freed.cost += cost;
  }
  return freed;
}

function daysSince(iso: string, now: number): number {
  return Math.max(0, (now - Date.parse(iso)) / DAY_MS);
}

export interface Dot {
  version: KeptVersion;
  /** Days ago it was written, and its radius in pixels. */
  days: number;
  radius: number;
  /** Whether the rule deletes it. */
  goes: boolean;
}

/** A file's versions as dots, oldest first, each as big as its bytes against the file's largest. */
export function dotsOf(history: KeyHistory, rule: Retention, now: number): Dot[] {
  const largest = Math.max(1, ...history.versions.map((version) => version.size));
  return history.versions
    .map((version) => ({
      version,
      days: daysSince(version.at, now),
      radius: version.is_marker
        ? SMALLEST_DOT + 1
        : SMALLEST_DOT + Math.sqrt(version.size / largest) * (LARGEST_DOT - SMALLEST_DOT),
      goes: isDeleted(version, rule, now),
    }))
    .reverse();
}

function isDeleted(version: KeptVersion, rule: Retention, now: number): boolean {
  if (version.is_current || version.is_marker || !version.replaced) return false;
  return Math.floor(daysSince(version.replaced, now)) >= rule.days && version.newer >= rule.keep;
}

/** 'Delete old versions 30 days after they're replaced, but keep the newest 3 of each file'. */
export function retentionWords(rule: Retention): string {
  const kept = rule.keep ? `, always keeping the newest ${rule.keep} of each file` : "";
  return `deleted ${rule.days} ${rule.days === 1 ? "day" : "days"} after they're replaced${kept}`;
}
