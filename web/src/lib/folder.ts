/**
 * What the S3 browser works out from a folder's entries, in the browser: what the search box keeps (its language is
 * nameQuery.ts: words, '.csv', 'part-0*', /regex/, >100MB, newer:7d, class:glacier, -word), the sort (folders first,
 * natural order so part-2 comes before part-10), the file types and storage classes to offer as filters, the totals,
 * and the browser's address.
 */

import type { BrowsedEntry } from "../api/types";
import { isAboutFolders, isAsking, markedWords, matchesQuery, parseQuery, type QueryTerm } from "./nameQuery";
import { typeOfName } from "./preview";
import { routeFor } from "./route";

export type SortColumn = "name" | "size" | "modified";

export interface TypeCount {
  type: string;
  files: number;
  bytes: number;
}

export interface Totals {
  folders: number;
  files: number;
  bytes: number;
  archived: number;
}

export interface Place {
  uri: string;
  file: string;
  deep: boolean;
}

const naturalOrder = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

function isFolder(entry: BrowsedEntry): boolean {
  return entry.kind !== "file";
}

/** A file known only by its path, such as one an address or a source names, as the browser lists files. */
export function fileFromUri(uri: string): BrowsedEntry {
  const key = uri.replace(/^s3:\/\/[^/]+\//, "");
  const name = key.split("/").at(-1) ?? key;
  return {
    kind: "file",
    name,
    key,
    uri,
    size: null,
    modified: null,
    storage_class: "STANDARD",
    archived: false,
    type: typeOfName(name),
    types: [],
  };
}

/** The entries the search box's text keeps, its times counted back from `now`. */
export function filterEntries(entries: BrowsedEntry[], text: string, now: number = Date.now()): BrowsedEntry[] {
  const terms = parseQuery(text, now);
  if (!isAsking(terms)) return entries;
  return entries.filter((entry) => matchesQuery(entry, terms));
}

/** Whether the search box asks for anything a search can look for. */
export function isSearching(text: string): boolean {
  return isAsking(parseQuery(text));
}

/** Whether the search box asks for folders by what they hold, which only the server can look up. */
export function isFolderSearch(text: string): boolean {
  return isAboutFolders(parseQuery(text));
}

function byName(first: BrowsedEntry, second: BrowsedEntry): number {
  return naturalOrder.compare(first.name, second.name);
}

function byColumn(column: SortColumn): (first: BrowsedEntry, second: BrowsedEntry) => number {
  if (column === "size") return (first, second) => (first.size ?? 0) - (second.size ?? 0) || byName(first, second);
  if (column === "modified") {
    return (first, second) =>
      Date.parse(first.modified ?? "0") - Date.parse(second.modified ?? "0") || byName(first, second);
  }
  return byName;
}

function byPath(first: BrowsedEntry, second: BrowsedEntry): number {
  return naturalOrder.compare(first.key.replace(/\/$/, ""), second.key.replace(/\/$/, ""));
}

/**
 * Folders (or buckets) first, then files, each by `column`: names in natural order, sizes, or when they changed.
 * Folders have no size or date, so they stay by name then, but for buckets (when they were made) and folders found by
 * what they hold (their files' total and newest). With
 * `wholePaths` (subfolders listed too), the name column sorts by whole path, folders and files together, so the list
 * reads like a tree: each folder, then what's in it; sorted by size or date, the folders keep that order.
 */
export function sortEntries(
  entries: BrowsedEntry[],
  column: SortColumn = "name",
  descending = false,
  wholePaths = false,
): BrowsedEntry[] {
  const direction = descending ? -1 : 1;
  if (wholePaths && column === "name") return [...entries].sort((first, second) => byPath(first, second) * direction);
  const compare = byColumn(column);
  const folders = entries.filter(isFolder);
  const files = entries.filter((entry) => !isFolder(entry));
  const hasValue = (entry: BrowsedEntry) => (column === "modified" ? Boolean(entry.modified) : entry.size !== null);
  const foldersHaveValues = column !== "name" && folders.some(hasValue);
  const folderNames = wholePaths ? byPath : byName;
  const foldersBy = column === "name" || foldersHaveValues ? compare : folderNames;
  const folderDirection = column === "name" || foldersHaveValues ? direction : 1;
  folders.sort((first, second) => foldersBy(first, second) * folderDirection);
  files.sort((first, second) => compare(first, second) * direction);
  return [...folders, ...files];
}

/** The file types among the entries, most files first: the search's chips. Files without a type aren't counted. */
export function countTypes(entries: BrowsedEntry[]): TypeCount[] {
  const found = new Map<string, TypeCount>();
  for (const entry of entries) {
    if (!entry.type) continue;
    const count = found.get(entry.type) ?? { type: entry.type, files: 0, bytes: 0 };
    count.files += 1;
    count.bytes += entry.size ?? 0;
    found.set(entry.type, count);
  }
  return [...found.values()].sort((a, b) => b.files - a.files || b.bytes - a.bytes || a.type.localeCompare(b.type));
}

/** How many folders and files, their size (files at this level only) and how many are archived. */
export function totalsOf(entries: BrowsedEntry[]): Totals {
  const totals: Totals = { folders: 0, files: 0, bytes: 0, archived: 0 };
  for (const entry of entries) {
    if (isFolder(entry)) {
      totals.folders += 1;
      continue;
    }
    totals.files += 1;
    totals.bytes += entry.size ?? 0;
    if (entry.archived) totals.archived += 1;
  }
  return totals;
}

export interface ClassCount {
  /** 'GLACIER', 'STANDARD_IA', ... or 'archived' for every file that needs a restore. */
  storage: string;
  files: number;
}

/** The storage classes among the files, most first, and how many are archived: the storage filter's choices. */
export function countClasses(entries: BrowsedEntry[]): ClassCount[] {
  const found = new Map<string, number>();
  let archived = 0;
  for (const entry of entries) {
    if (isFolder(entry)) continue;
    const storage = (entry.storage_class || "STANDARD").toUpperCase();
    found.set(storage, (found.get(storage) ?? 0) + 1);
    if (entry.archived) archived += 1;
  }
  const counts = [...found].map(([storage, files]) => ({ storage, files }));
  counts.sort((first, second) => second.files - first.files || first.storage.localeCompare(second.storage));
  return archived ? [...counts, { storage: "archived", files: archived }] : counts;
}

/** Merges entries looked up or listed later into those listed already, each key once. */
export function mergeEntries(listed: BrowsedEntry[], more: BrowsedEntry[]): BrowsedEntry[] {
  const known = new Set(listed.map((entry) => entry.key));
  return [...listed, ...more.filter((entry) => !known.has(entry.key))];
}

/** Where an entry sits below a folder listed with its subfolders: 'events/2026/' for s3://b/raw/events/2026/a.csv. */
export function folderBelow(entry: BrowsedEntry, prefix: string): string {
  const key = isFolder(entry) ? entry.key.replace(/\/$/, "") : entry.key;
  const rest = key.slice(prefix.length);
  const cut = rest.lastIndexOf("/");
  return cut < 0 ? "" : rest.slice(0, cut + 1);
}

/** The browser's address for a folder, a file shown beside it, and whether subfolders are listed too. */
export function browseRoute(place: Partial<Place>): string {
  return routeFor("s3", "browse", {
    uri: place.uri ?? "",
    file: place.file ?? "",
    deep: place.deep ? "1" : "",
  });
}

/** Where the browser's address points. */
export function placeOf(args: Record<string, string>): Place {
  return { uri: args.uri ?? "", file: args.file ?? "", deep: args.deep === "1" };
}

/** The address of the folder above: 's3://b/x/y/' -> 's3://b/x/', 's3://b/' -> '' (every bucket). */
export function parentUri(uri: string): string {
  const match = /^s3:\/\/([^/]+)\/(.*)$/.exec(uri);
  if (!match) return "";
  const [, bucket, key] = match;
  if (!key) return "";
  const parts = key.replace(/\/$/, "").split("/");
  parts.pop();
  return `s3://${bucket}/${parts.length ? `${parts.join("/")}/` : ""}`;
}

/**
 * Where the search box looks: the folder on screen ('here', what's listed of it, plus names S3 is asked for), the
 * folder and every folder below it ('below'), or the whole bucket ('bucket'). The last two are read by the server.
 */
export type Scope = "here" | "below" | "bucket";

export interface ScopeChoice {
  scope: Scope;
  label: string;
}

/**
 * The places a search can cover from a folder, the folder itself first. With subfolders listed, the list already
 * holds what's below it; at a bucket's top, below it is the whole bucket.
 */
export function scopeChoices(uri: string, deep: boolean): ScopeChoice[] {
  const prefix = uri.replace(/^s3:\/\/[^/]+\//, "");
  if (!/^s3:\/\/[^/]+\//.test(uri)) return [];
  const here: ScopeChoice = { scope: "here", label: deep ? "This folder and below" : "This folder" };
  const choices = [here];
  if (!deep && prefix) choices.push({ scope: "below", label: "And subfolders" });
  if (prefix || !deep) choices.push({ scope: "bucket", label: "Whole bucket" });
  return choices;
}

/** The folder a search of `scope` reads below on the server: '' for 'here', which only filters what's listed. */
export function scopeRoot(uri: string, scope: Scope): string {
  const bucket = /^s3:\/\/([^/]+)\//.exec(uri)?.[1];
  if (!bucket || scope === "here") return "";
  return scope === "bucket" ? `s3://${bucket}/` : uri;
}

/** In words, where a search of `scope` looked: 'in raw/', 'below raw/', 'in the whole bucket'. */
export function scopePlace(uri: string, scope: Scope): string {
  const prefix = uri.replace(/^s3:\/\/[^/]+\//, "");
  const folder = prefix
    ? (prefix.split("/").filter(Boolean).at(-1) ?? prefix)
    : (/^s3:\/\/([^/]+)\//.exec(uri)?.[1] ?? "");
  if (scope === "bucket" || (scope === "below" && !prefix)) return "in the whole bucket";
  return scope === "below" ? `in ${folder}/ and below` : `in ${folder}${prefix ? "/" : ""}`;
}

/**
 * How well a name matches the search's words, best first: 0 it is the word, 1 it starts with one, 2 it holds them,
 * 3 it matched by anything else (a type, a size, a pattern).
 */
export function matchRank(entry: BrowsedEntry, terms: QueryTerm[]): number {
  const words = markedWords(terms);
  if (!words.length) return 3;
  const name = entry.name.toLowerCase();
  const stem = name.replace(/\.[^.]*$/, "");
  if (words.some((word) => name === word || stem === word)) return 0;
  if (words.some((word) => name.startsWith(word))) return 1;
  return 2;
}

/** Entries in the order they're in, the best matches for the search's words first. */
export function rankEntries(entries: BrowsedEntry[], text: string): BrowsedEntry[] {
  const terms = parseQuery(text);
  if (!markedWords(terms).length) return entries;
  const ranked = entries.map((entry, place) => ({ entry, place, rank: matchRank(entry, terms) }));
  ranked.sort((first, second) => first.rank - second.rank || first.place - second.place);
  return ranked.map((each) => each.entry);
}

/** The parts of a name to mark for the search's words: [start, end) spans, in order, none overlapping. */
export function matchSpans(name: string, text: string): [number, number][] {
  const lower = name.toLowerCase();
  const spans: [number, number][] = [];
  for (const word of markedWords(parseQuery(text))) {
    let from = lower.indexOf(word);
    while (from >= 0) {
      spans.push([from, from + word.length]);
      from = lower.indexOf(word, from + word.length);
    }
  }
  spans.sort((first, second) => first[0] - second[0]);
  const merged: [number, number][] = [];
  for (const span of spans) {
    const last = merged.at(-1);
    if (last && span[0] <= last[1]) last[1] = Math.max(last[1], span[1]);
    else merged.push([span[0], span[1]]);
  }
  return merged;
}

/**
 * The one word a folder's names can be looked up by in S3 (names starting with it, as typed, since S3's names are
 * case-sensitive), or '' when the search is anything else.
 */
export function lookupWord(text: string): string {
  const terms = parseQuery(text);
  const only = terms.length === 1 ? terms[0] : undefined;
  const isOneWord = only?.kind === "word" && !only.negated;
  const word = isOneWord ? text.trim() : "";
  return word.includes("/") ? "" : word;
}
