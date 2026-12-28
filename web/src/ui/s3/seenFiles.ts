/**
 * The S3 files listed since the page was opened, so the code editor's box can find one by part of its name: a bucket
 * can hold millions, so what hasn't been listed isn't searched. Kept in memory only.
 */

import type { BrowsedEntry } from "../../api/types";

const MOST_KEPT = 20_000;

const seen = new Map<string, BrowsedEntry>();

/** Keeps a listing's files, the ones listed first making room past MOST_KEPT. */
export function rememberFiles(entries: BrowsedEntry[]): void {
  for (const entry of entries.slice(0, MOST_KEPT)) {
    if (entry.kind === "file") seen.set(entry.uri, entry);
  }
  for (const uri of [...seen.keys()].slice(0, Math.max(0, seen.size - MOST_KEPT))) seen.delete(uri);
}

export function seenFiles(): BrowsedEntry[] {
  return [...seen.values()];
}
