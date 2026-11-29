/**
 * What the S3 browser works out about a folder from its listing, in the page: where its space goes (by subfolder when
 * everything below it is listed, else by file type), and what changed since an earlier visit, from a look at it kept
 * in the browser (a key's size and when it changed, per folder). Pure: the store and the time are passed in, so
 * Vitest checks it.
 */

import type { BrowsedEntry } from "../api/types";
import type { Part } from "./treemap";

export interface FolderLook {
  /** When it was looked at (ms since 1970). */
  at: number;
  /** Each file's key -> [size, changed (ms)]. */
  files: Record<string, [number, number]>;
}

export interface Visits {
  /** The look before this visit's, what this visit compares with. */
  before: FolderLook | null;
  /** This visit's look (replaced while the visit lasts). */
  latest: FolderLook | null;
}

export interface Changes {
  since: number;
  added: string[];
  removed: string[];
  changed: string[];
  /** How many bytes more (or fewer) the files add up to. */
  grown: number;
}

export interface KeptLooks {
  read(key: string): string | null;
  write(key: string, text: string): void;
  remove(key: string): void;
}

export const VISIT_GAP_MS = 30 * 60 * 1000;
export const MOST_FILES_KEPT = 2_000;
export const MOST_FOLDERS_KEPT = 20;
const PREFIX = "aa-s3-look:";
const INDEX_KEY = "aa-s3-looks";

/** The space by subfolder below `prefix` (files directly in it as one part), each part opening its folder. */
export function spaceBySubfolder(entries: BrowsedEntry[], bucket: string, prefix: string): Part[] {
  const bytes = new Map<string, number>();
  for (const entry of entries) {
    if (entry.kind !== "file") continue;
    const rest = entry.key.slice(prefix.length);
    const cut = rest.indexOf("/");
    const child = cut < 0 ? "" : rest.slice(0, cut + 1);
    bytes.set(child, (bytes.get(child) ?? 0) + (entry.size ?? 0));
  }
  return [...bytes].map(([child, value]) => ({
    label: child || "files here",
    value,
    target: child ? `s3://${bucket}/${prefix}${child}` : "",
  }));
}

/** The space by file type ('csv', 'parquet', or 'no type'), opening nothing. */
export function spaceByType(entries: BrowsedEntry[]): Part[] {
  const bytes = new Map<string, number>();
  for (const entry of entries) {
    if (entry.kind !== "file") continue;
    const type = entry.type ? `.${entry.type}` : "no type";
    bytes.set(type, (bytes.get(type) ?? 0) + (entry.size ?? 0));
  }
  return [...bytes].map(([label, value]) => ({ label, value, target: "" }));
}

/** A folder's files as a look to keep (at most MOST_FILES_KEPT, the newest changed first). */
export function lookOf(entries: BrowsedEntry[], at: number): FolderLook {
  const files = entries.filter((entry) => entry.kind === "file");
  const newest = files.sort((a, b) => Date.parse(b.modified ?? "0") - Date.parse(a.modified ?? "0"));
  const kept: Record<string, [number, number]> = {};
  for (const entry of newest.slice(0, MOST_FILES_KEPT)) {
    kept[entry.key] = [entry.size ?? 0, Date.parse(entry.modified ?? "0") || 0];
  }
  return { at, files: kept };
}

/** What changed from an earlier look to a newer one: files added, gone, changed (size or time), and bytes grown. */
export function changesBetween(before: FolderLook, after: FolderLook): Changes {
  const added: string[] = [];
  const changed: string[] = [];
  let grown = 0;
  for (const [key, [size, time]] of Object.entries(after.files)) {
    const earlier = before.files[key];
    if (!earlier) {
      added.push(key);
      grown += size;
      continue;
    }
    if (earlier[0] !== size || earlier[1] !== time) changed.push(key);
    grown += size - earlier[0];
  }
  const removed = Object.keys(before.files).filter((key) => !(key in after.files));
  for (const key of removed) grown -= before.files[key]?.[0] ?? 0;
  return { since: before.at, added, removed, changed, grown };
}

/** Whether anything changed. */
export function hasChanges(changes: Changes): boolean {
  return changes.added.length + changes.removed.length + changes.changed.length > 0;
}

function parsed(text: string | null): Visits {
  if (!text) return { before: null, latest: null };
  try {
    const visits = JSON.parse(text) as Visits;
    return { before: visits.before ?? null, latest: visits.latest ?? null };
  } catch {
    return { before: null, latest: null };
  }
}

/**
 * The visits kept for a folder, with `look` (made now) recorded: within VISIT_GAP_MS of the latest look it's the
 * same visit (the latest replaced, `before` kept), else a new one (the latest becomes `before`).
 */
export function withLook(visits: Visits, look: FolderLook): Visits {
  const isSameVisit = visits.latest !== null && look.at - visits.latest.at < VISIT_GAP_MS;
  return { before: isSameVisit ? visits.before : visits.latest, latest: look };
}

function keptFolders(store: KeptLooks): string[] {
  try {
    const folders = JSON.parse(store.read(INDEX_KEY) ?? "[]");
    return Array.isArray(folders) ? folders.filter((folder) => typeof folder === "string") : [];
  } catch {
    return [];
  }
}

/**
 * Records this look at a folder and gives what changed since the visit before (null on a first visit). Keeps the
 * MOST_FOLDERS_KEPT folders looked at last, forgetting the others.
 */
export function recordLook(store: KeptLooks, folder: string, look: FolderLook): Changes | null {
  const visits = withLook(parsed(store.read(PREFIX + folder)), look);
  const folders = [folder, ...keptFolders(store).filter((kept) => kept !== folder)];
  for (const forgotten of folders.slice(MOST_FOLDERS_KEPT)) store.remove(PREFIX + forgotten);
  store.write(INDEX_KEY, JSON.stringify(folders.slice(0, MOST_FOLDERS_KEPT)));
  store.write(PREFIX + folder, JSON.stringify(visits));
  return visits.before ? changesBetween(visits.before, look) : null;
}
