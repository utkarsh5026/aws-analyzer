/**
 * What the knowledge base list does with the knowledge bases it read, none of it asking AWS: the views that keep some
 * of them (all, worth a look, healthy, nothing to search) and how many each keeps, the search (every word in the name,
 * ID, description, vector store, model or data sources), the order a click on a column sorts by, the facts shown at a
 * glance, and the address of each step's read and of Analyze's. Lambda's function list (functionList.ts) is its model.
 */

import type { KbListing, KbListStep, ListedKb } from "../api/kbList";
import { changedAgo } from "./ago";
import { type GlanceFact, monthlyMoney, type StepState, shortCount, tookWords } from "./functionList";
import { BEDROCK_KB } from "./kbPages";

export { monthlyMoney, shortCount, tookWords };

/** The list's address, #/bedrock_kb/kbs: it takes the place of the kbs() report. */
export const KB_LIST_PAGE = "kbs";
export const KB_STEPS: KbListStep[] = ["list", "details"];

/** A view of the list: what it says, which knowledge bases it keeps, and whether it's offered only when it keeps one. */
export interface KbChip {
  key: string;
  label: string;
  keeps: (kb: ListedKb) => boolean;
  onlyWhenAny?: boolean;
}

/** Whether its status is a warning: anything but healthy, empty or not known. */
export function isWorthALook(kb: ListedKb): boolean {
  return kb.tone === "bad" || kb.tone === "warn";
}

/** Whether none of its data sources ever finished a sync, so searches find nothing. */
export function hasNothingToSearch(kb: ListedKb): boolean {
  return kb.is_described && !kb.describe_error && kb.documents === null && isWorthALook(kb);
}

export const KB_CHIPS: KbChip[] = [
  { key: "all", label: "All", keeps: () => true },
  { key: "attention", label: "Worth a look", keeps: isWorthALook },
  { key: "healthy", label: "Healthy", keeps: (kb) => kb.tone === "ok" },
  { key: "nothing", label: "Nothing to search", keeps: hasNothingToSearch, onlyWhenAny: true },
];

/** How many knowledge bases each view keeps, by its key. */
export function chipCounts(kbs: ListedKb[]): Record<string, number> {
  return Object.fromEntries(KB_CHIPS.map((chip) => [chip.key, kbs.filter(chip.keeps).length]));
}

/** The views worth offering: every one but those that keep nothing, the one picked always. */
export function offeredChips(counts: Record<string, number>, picked: string): KbChip[] {
  return KB_CHIPS.filter((chip) => !chip.onlyWhenAny || (counts[chip.key] ?? 0) > 0 || chip.key === picked);
}

/** Its status as a pill: 'Reading' until it's described, unless Bedrock already says it FAILED. */
export function kbStatus(kb: ListedKb): { label: string; tone: string } {
  return { label: kb.status || "Reading", tone: kb.tone };
}

/** Whether every word of `text` is in its name, ID, description, status, vector store, model or data sources. */
export function matchesSearch(kb: ListedKb, text: string): boolean {
  const searched = [
    kb.name,
    kb.id,
    kb.description,
    kb.status,
    kb.kind,
    kb.vector_store,
    kb.embedding_model,
    ...kb.sources.map((source) => `${source.name} ${source.kind} ${source.location}`),
  ]
    .join(" ")
    .toLowerCase();
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return words.every((word) => searched.includes(word));
}

/** The columns a click sorts by. */
export type KbSortColumn = "name" | "problems" | "documents" | "failed" | "synced" | "cost";

/** The order the list is in: the column, and whether largest (worst, newest) first. */
export interface KbSorting {
  column: KbSortColumn;
  descending: boolean;
}

export const FIRST_SORT: KbSorting = { column: "problems", descending: true };

function compareRanks(one: number[], other: number[]): number {
  for (let index = 0; index < Math.max(one.length, other.length); index++) {
    const difference = (one[index] ?? 0) - (other[index] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

const COLUMN_VALUES: Partial<Record<KbSortColumn, (kb: ListedKb) => number | null>> = {
  documents: (kb) => kb.documents,
  failed: (kb) => kb.failed,
  synced: (kb) => (kb.last_sync ? Date.parse(kb.last_sync) : null),
  cost: (kb) => kb.monthly_cost,
};

function compareBy(column: KbSortColumn): (one: ListedKb, other: ListedKb) => number {
  if (column === "name") return (one, other) => one.name.localeCompare(other.name);
  const value = COLUMN_VALUES[column];
  if (!value) return (one, other) => compareRanks(one.rank, other.rank);
  return (one, other) => (value(one) ?? 0) - (value(other) ?? 0);
}

/** The knowledge bases in the order asked, ties by name; one with nothing in the column goes last either way. */
export function sortKbs(kbs: ListedKb[], sorting: KbSorting): ListedKb[] {
  const compare = compareBy(sorting.column);
  const direction = sorting.descending ? -1 : 1;
  const value = COLUMN_VALUES[sorting.column];
  const isMissing = (kb: ListedKb) => value !== undefined && value(kb) === null;
  return [...kbs].sort((one, other) => {
    const missing = Number(isMissing(one)) - Number(isMissing(other));
    if (missing) return missing;
    return direction * compare(one, other) || one.name.localeCompare(other.name);
  });
}

/** The order after a click on `column`: the other way when it's the one sorted by, else name A to Z, the rest largest first. */
export function nextSorting(sorting: KbSorting, column: KbSortColumn): KbSorting {
  if (sorting.column === column) return { column, descending: !sorting.descending };
  return { column, descending: column !== "name" };
}

/** The knowledge bases the view and the search keep, in the order asked. */
export function shownKbs(kbs: ListedKb[], options: { chip: string; text: string; sorting: KbSorting }): ListedKb[] {
  const chip = KB_CHIPS.find((each) => each.key === options.chip);
  const kept = kbs.filter((kb) => (chip?.keeps(kb) ?? true) && matchesSearch(kb, options.text));
  return sortKbs(kept, options.sorting);
}

/** The line under its name: 'OpenSearch Serverless · 2 data sources', or its ID until it's described. */
export function builtLine(kb: ListedKb): string {
  if (kb.describe_error) return "Couldn't read its settings";
  if (!kb.is_described) return kb.id;
  const sources = `${kb.sources.length} data source${kb.sources.length === 1 ? "" : "s"}`;
  return [kb.vector_store || kb.kind, sources].filter(Boolean).join(" · ");
}

/** When its newest sync started, in a few characters: '3 d ago', 'never', '—' when that isn't known. */
export function syncedWords(kb: ListedKb, now = Date.now()): string {
  if (kb.last_sync) return changedAgo(kb.last_sync, now);
  return kb.status === "Never synced" ? "never" : "—";
}

/** The six facts a picked knowledge base shows before anything more is read, all from the list. */
export function glanceFacts(kb: ListedKb, now = Date.now()): GlanceFact[] {
  return [
    { label: "Vector store", value: kb.vector_store || "—" },
    { label: "Embedding model", value: kb.embedding_model || "—" },
    { label: "Last sync", value: syncedWords(kb, now) },
    { label: "Files read", value: shortCount(kb.documents) },
    { label: "Files failed", value: shortCount(kb.failed) },
    { label: "Idle cost / month", value: monthlyMoney(kb.monthly_cost) },
  ];
}

/** GET of a knowledge base's Overview, what Analyze reads: its files compared with S3, its syncs and its findings. */
export function analyzeAddress(ref: string): string {
  return `api/${BEDROCK_KB}/kbs/${encodeURIComponent(ref)}/overview`;
}

/** The step to read after the ones done, or null once every step is. */
export function nextStep(listing: KbListing): KbListStep | null {
  return KB_STEPS.find((step) => !listing.steps.includes(step)) ?? null;
}

/** GET /api/bedrock_kb/kbs for a step. */
export function listAddress(step: KbListStep, refresh = false): string {
  const query = new URLSearchParams({ step });
  if (refresh) query.set("refresh", "true");
  return `api/${BEDROCK_KB}/kbs?${query.toString()}`;
}

/** One step in the tracker over the list: what it reads, in a few words, and where it stands. */
export interface KbStepLine {
  step: KbListStep;
  label: string;
  title: string;
  state: StepState;
}

const STEP_WORDS: Record<KbListStep, { label: string; title: string }> = {
  list: { label: "Knowledge bases", title: "Listing the region's knowledge bases…" },
  details: { label: "Data sources and syncs", title: "Reading each one's settings, data sources and latest syncs…" },
};

/** The tracker's two lines, from the steps read so far, the one being read, and whether it failed. */
export function stepLines(done: KbListStep[], reading: KbListStep | null, failed: boolean): KbStepLine[] {
  return KB_STEPS.map((step) => {
    let state: StepState = "waiting";
    if (done.includes(step)) state = "done";
    else if (step === reading) state = failed ? "failed" : "reading";
    return { step, ...STEP_WORDS[step], state };
  });
}

/** The localStorage key the last list is kept under, and the most characters of one kept there. */
export const REMEMBERED_KEY = "aa-kl:default";
export const REMEMBER_MOST_CHARS = 2_000_000;

/** A list kept in localStorage, or null when there's none or it isn't one (an older page's, or cut short). */
export function parseRemembered(text: string | null): KbListing | null {
  if (!text) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  const listing = value as Partial<KbListing> | null;
  const isListing =
    Array.isArray(listing?.kbs) && Array.isArray(listing?.steps) && typeof listing?.read_at === "string";
  return isListing ? (listing as KbListing) : null;
}

/** What the list says when a view or search keeps nothing. */
export function emptyWords(listing: KbListing, text: string, chip: string): string {
  const region = listing.region || "this region";
  if (!listing.kbs.length) return `No knowledge bases in ${region}. They're regional, so check the region first.`;
  if (text) return `No knowledge base matches '${text}'${chip === "all" ? "" : " in this view"}.`;
  if (chip === "healthy") return "None of them is healthy yet.";
  if (chip === "attention") return "Nothing is worth a look.";
  return "No knowledge base in this view.";
}
