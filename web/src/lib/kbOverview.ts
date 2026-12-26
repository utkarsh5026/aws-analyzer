/**
 * What a knowledge base's Overview draws, worked out from its page (pure): where the verdict's buttons go, the colour
 * class of each file's square, the syncs as dots on a lane per data source, and how a sync, a state count and the
 * waiting files read in words.
 */

import type { FileSquare, KbOverview, KbSync, StateCount } from "../api/kb";
import { FILES_TAB, kbPage, SYNCS_TAB } from "./kbPages";

const DAY_MS = 86_400_000;
const SMALLEST_DOT = 4;
const LARGEST_DOT = 13;
const COMPLETE = "COMPLETE";
const FAILED = "FAILED";
const WAITING_STATES = ["changed", "new", "deleted"];

/** A button of the verdict: its words, where it goes, and whether it's the one to press first. */
export interface KbLink {
  label: string;
  href: string;
  isPrimary: boolean;
}

/**
 * The verdict's buttons: the failed files first when there are some, then the Syncs tab for the ones waiting for a sync, else the
 * Syncs tab when a sync failed or none ran; the first is filled.
 */
export function kbVerdictLinks(page: KbOverview, name: string): KbLink[] {
  const links: Omit<KbLink, "isPrimary">[] = [];
  if (page.tally.failed) links.push({ label: "Failed files", href: kbPage(name, FILES_TAB, { state: "failed" }) });
  if (page.tally.waiting) links.push({ label: "Sync them", href: kbPage(name, SYNCS_TAB) });
  const syncFailed = page.sources.some((source) => source.last_status === FAILED);
  const neverSynced = !page.last_sync && page.sources.length > 0;
  if (links.length < 2 && (syncFailed || neverSynced)) links.push({ label: "Syncs", href: kbPage(name, SYNCS_TAB) });
  return links.map((link, index) => ({ ...link, isPrimary: index === links.length - 1 }));
}

/** The class that colours a file's square by its state: 'aa-sq-failed', ... 'aa-sq-indexed'. */
export function squareClass(square: Pick<FileSquare, "state">): string {
  return `aa-sq-${square.state || "unknown"}`;
}

/** A square's tooltip: the file, its state and its data source. */
export function squareTitle(square: FileSquare): string {
  return `${square.name} · ${square.label.toLowerCase()} · ${square.data_source}`;
}

/** '1 changed · 1 new · 1 deleted': the files waiting for a sync, by state, '' when none. */
export function waitingWords(counts: StateCount[]): string {
  const words = { changed: "changed", new: "new", deleted: "deleted" } as Record<string, string>;
  return counts
    .filter((count) => WAITING_STATES.includes(count.state) && count.count)
    .map((count) => `${count.count.toLocaleString("en-US")} ${words[count.state]}`)
    .join(" · ");
}

/** A whole of the counts' parts as shares 0 to 1, in the order given. */
export function countShares(counts: StateCount[]): { state: string; share: number }[] {
  const total = counts.reduce((sum, count) => sum + count.count, 0);
  return counts.map((count) => ({ state: count.state, share: total ? count.count / total : 0 }));
}

/** One sync as a dot: its lane, how many days before `now` it started, its size by what it changed, and its tone. */
export interface SyncDot {
  sync: KbSync;
  lane: number;
  daysAgo: number;
  radius: number;
  /** 'bad' for a sync that failed, 'warn' for one that left files failed, 'run' for one still going, '' else. */
  tone: string;
}

/** How many documents a sync changed: added, modified and deleted. */
export function syncChanges(sync: KbSync): number {
  return sync.new + sync.modified + sync.deleted;
}

function dotTone(sync: KbSync): string {
  if (sync.status === FAILED) return "bad";
  if (sync.status !== COMPLETE) return "run";
  return sync.failed ? "warn" : "";
}

/** The data sources the timeline gives a lane, in the order the page lists them, then any only a sync names. */
export function syncLanes(page: Pick<KbOverview, "sources" | "syncs">): string[] {
  const lanes = page.sources.map((source) => source.name);
  for (const sync of page.syncs) if (!lanes.includes(sync.data_source)) lanes.push(sync.data_source);
  return lanes;
}

/** Each sync of the window as a dot on its data source's lane, the largest change drawn LARGEST_DOT wide. */
export function syncDots(page: Pick<KbOverview, "sources" | "syncs">, now: number): SyncDot[] {
  const lanes = syncLanes(page);
  const largest = Math.max(1, ...page.syncs.map(syncChanges));
  return page.syncs
    .filter((sync) => sync.started)
    .map((sync) => {
      const changes = syncChanges(sync);
      const radius = SMALLEST_DOT + (LARGEST_DOT - SMALLEST_DOT) * Math.sqrt(changes / largest);
      const daysAgo = Math.max(0, (now - Date.parse(sync.started ?? "")) / DAY_MS);
      return { sync, lane: lanes.indexOf(sync.data_source), daysAgo, radius, tone: dotTone(sync) };
    });
}

/** A sync in words, for its dot's tooltip: '1 Dec, docs-s3: done, 4 changed, 2 failed'. */
export function syncWords(sync: KbSync): string {
  const day = sync.started
    ? new Date(sync.started).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })
    : "";
  const outcome = sync.status === COMPLETE ? "done" : sync.status.toLowerCase().replaceAll("_", " ");
  const parts = [`${day}, ${sync.data_source}: ${outcome}`];
  if (sync.status === COMPLETE) parts.push(`${syncChanges(sync).toLocaleString("en-US")} changed`);
  if (sync.failed) parts.push(`${sync.failed.toLocaleString("en-US")} failed`);
  const [reason] = sync.reasons;
  return reason ? `${parts.join(", ")} (${reason})` : parts.join(", ");
}

/**
 * What the timeline says when it has nothing to draw: no sync in the window, and when the newest one was and how it
 * went, or that none ever ran.
 */
export function noSyncWords(page: Pick<KbOverview, "newest_sync" | "sync_days">, ago: string): string {
  const newest = page.newest_sync;
  if (!newest) return "It has never been synced, so there is nothing to draw.";
  const outcome = newest.status === COMPLETE ? "finished" : newest.status.toLowerCase().replaceAll("_", " ");
  return `No sync in the last ${page.sync_days} days. The newest, ${ago}, ${outcome}.`;
}
