/**
 * What the OpenSearch list does with the domains and Serverless collections it read, none of it asking AWS: the views
 * that keep some of them and how many each keeps, the search (every word in the name, ID, kind, status or who can
 * reach it), the order a click on a column sorts by, the facts shown at a glance, Serverless's capacity in words, and
 * the address of each step's read. The knowledge base list (kbList.ts) is its model.
 */

import type { ListedStore, ServerlessCapacity, StoreListing, StoreListStep } from "../api/opensearch";
import { changedAgo } from "./ago";
import { type GlanceFact, monthlyMoney, type StepState, shortCount, tookWords } from "./functionList";
import { matchesTyped } from "./pasted";
import { OPENSEARCH, storeAddress } from "./storePage";

export { monthlyMoney, shortCount, tookWords };

export const STORE_STEPS: StoreListStep[] = ["list", "details"];

/** A view of the list: what it says, which domains and collections it keeps, and whether it's offered only when it keeps one. */
export interface StoreChip {
  key: string;
  label: string;
  keeps: (store: ListedStore) => boolean;
  onlyWhenAny?: boolean;
}

/** Whether its status is a warning: anything but healthy, empty or not known. */
export function isWorthALook(store: ListedStore): boolean {
  return store.tone === "bad" || store.tone === "warn";
}

export const STORE_CHIPS: StoreChip[] = [
  { key: "all", label: "All", keeps: () => true },
  { key: "attention", label: "Worth a look", keeps: isWorthALook },
  { key: "collection", label: "Serverless", keeps: (store) => store.kind === "collection", onlyWhenAny: true },
  { key: "domain", label: "Domains", keeps: (store) => store.kind === "domain", onlyWhenAny: true },
];

/** How many domains and collections each view keeps, by its key. */
export function chipCounts(stores: ListedStore[]): Record<string, number> {
  return Object.fromEntries(STORE_CHIPS.map((chip) => [chip.key, stores.filter(chip.keeps).length]));
}

/** The views worth offering: every one but those that keep nothing, the one picked always. */
export function offeredChips(counts: Record<string, number>, picked: string): StoreChip[] {
  return STORE_CHIPS.filter((chip) => !chip.onlyWhenAny || (counts[chip.key] ?? 0) > 0 || chip.key === picked);
}

/** Its status as a pill: 'Reading' until it's described, unless its status is known already. */
export function storeStatus(store: ListedStore): { label: string; tone: string } {
  return { label: store.status || "Reading", tone: store.tone };
}

/** Whether every word of `text` is in its name, ID, kind, description, status, or who can reach it. */
export function matchesSearch(store: ListedStore, text: string): boolean {
  const searched = [
    store.name,
    store.id,
    store.kind,
    store.kind_words,
    store.description,
    store.status,
    store.reach,
  ].join(" ");
  return matchesTyped({ service: OPENSEARCH, names: [store.name, store.id], text: searched }, text);
}

/** The address of an OpenSearch typed in the search box ('https://localhost:9200'), or '' when it isn't one. */
export function typedAddress(text: string): string {
  const typed = text.trim().replace(/\/+$/, "");
  return /^https?:\/\/[^\s/]+$/i.test(typed) ? typed : "";
}

/** The columns a click sorts by. */
export type StoreSortColumn = "name" | "problems" | "size" | "reach" | "created" | "cost";

/** The order the list is in: the column, and whether largest (worst, newest) first. */
export interface StoreSorting {
  column: StoreSortColumn;
  descending: boolean;
}

export const FIRST_SORT: StoreSorting = { column: "problems", descending: true };

function compareRanks(one: number[], other: number[]): number {
  for (let index = 0; index < Math.max(one.length, other.length); index++) {
    const difference = (one[index] ?? 0) - (other[index] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

const COLUMN_VALUES: Partial<Record<StoreSortColumn, (store: ListedStore) => number | null>> = {
  created: (store) => (store.created ? Date.parse(store.created) : null),
  cost: (store) => store.monthly_cost,
};

/** Who can reach one, from the most closed to the most open. */
const REACH_ORDER = ["", "VPC only", "AWS only", "public"];

function compareBy(column: StoreSortColumn): (one: ListedStore, other: ListedStore) => number {
  if (column === "name") return (one, other) => one.name.localeCompare(other.name);
  if (column === "reach") return (one, other) => REACH_ORDER.indexOf(one.reach) - REACH_ORDER.indexOf(other.reach);
  if (column === "size") return (one, other) => Number.parseFloat(one.runs_on) - Number.parseFloat(other.runs_on) || 0;
  const value = COLUMN_VALUES[column];
  if (!value) return (one, other) => compareRanks(one.rank, other.rank);
  return (one, other) => (value(one) ?? 0) - (value(other) ?? 0);
}

/** The list in the order asked, ties by name; one with nothing in the column goes last either way. */
export function sortStores(stores: ListedStore[], sorting: StoreSorting): ListedStore[] {
  const compare = compareBy(sorting.column);
  const direction = sorting.descending ? -1 : 1;
  const value = COLUMN_VALUES[sorting.column];
  const isMissing = (store: ListedStore) => value !== undefined && value(store) === null;
  return [...stores].sort((one, other) => {
    const missing = Number(isMissing(one)) - Number(isMissing(other));
    if (missing) return missing;
    return direction * compare(one, other) || one.name.localeCompare(other.name);
  });
}

/** The order after a click on `column`: the other way when it's the one sorted by, else name A to Z, the rest largest first. */
export function nextSorting(sorting: StoreSorting, column: StoreSortColumn): StoreSorting {
  if (sorting.column === column) return { column, descending: !sorting.descending };
  return { column, descending: column !== "name" };
}

/** The domains and collections the view and the search keep, in the order asked. */
export function shownStores(
  stores: ListedStore[],
  options: { chip: string; text: string; sorting: StoreSorting },
): ListedStore[] {
  const chip = STORE_CHIPS.find((each) => each.key === options.chip);
  const kept = stores.filter((store) => (chip?.keeps(store) ?? true) && matchesSearch(store, options.text));
  return sortStores(kept, options.sorting);
}

/** The line under its name: 'Serverless · vector search', or what it is until it's described. */
export function kindLine(store: ListedStore): string {
  return store.describe_error ? "Couldn't read its settings" : store.kind_words;
}

/** When it was made, in a few characters; '—' for a domain, which AWS doesn't say it for. */
export function createdWords(store: ListedStore, now = Date.now()): string {
  return store.created ? changedAgo(store.created, now) : "—";
}

/** The six facts a picked one shows before anything more is read, all from the list. */
export function glanceFacts(store: ListedStore, now = Date.now()): GlanceFact[] {
  return [
    { label: "Kind", value: store.kind_words },
    { label: store.kind === "domain" ? "Data nodes" : "Billed at least", value: store.runs_on || "—" },
    { label: "Reached from", value: store.reach || "—" },
    { label: "Made", value: createdWords(store, now) },
    { label: "Warnings", value: shortCount(store.warnings) },
    { label: "Cost / month", value: monthlyMoney(store.monthly_cost) },
  ];
}

/** GET of its page's Overview, what Analyze reads: its indexes, their vectors and its findings. */
export function analyzeAddress(ref: string): string {
  return storeAddress(ref);
}

/** 6.1 -> '6.1', 5 -> '5': OCUs. */
export function ocuWords(ocus: number): string {
  return String(Math.round(ocus * 10) / 10);
}

/** The OCUs used lately, indexing and search together; null when CloudWatch says nothing. */
export function usedOcus(capacity: ServerlessCapacity): number | null {
  return capacity.indexing === null || capacity.search === null ? null : capacity.indexing + capacity.search;
}

/** What Serverless's bill is made of, in a sentence. */
export function capacityWords(capacity: ServerlessCapacity): string {
  const used = usedOcus(capacity);
  const least = `${ocuWords(capacity.minimum)} OCU are billed with no traffic at all`;
  if (used === null) return `${least}.`;
  if (used <= capacity.minimum) return `${least}, and lately that's all it needed.`;
  return `${least}; traffic took it to ${ocuWords(used)} on average over the last ${capacity.hours} h.`;
}

/** The step to read after the ones done, or null once every step is. */
export function nextStep(listing: StoreListing): StoreListStep | null {
  return STORE_STEPS.find((step) => !listing.steps.includes(step)) ?? null;
}

/** GET /api/opensearch/stores for a step. */
export function listAddress(step: StoreListStep, refresh = false): string {
  const query = new URLSearchParams({ step });
  if (refresh) query.set("refresh", "true");
  return `api/${OPENSEARCH}/stores?${query.toString()}`;
}

/** One step in the tracker over the list: what it reads, in a few words, and where it stands. */
export interface StoreStepLine {
  step: StoreListStep;
  label: string;
  title: string;
  state: StepState;
}

const STEP_WORDS: Record<StoreListStep, { label: string; title: string }> = {
  list: { label: "Collections and domains", title: "Listing the region's Serverless collections and domains…" },
  details: { label: "Settings and capacity", title: "Reading each one's settings, and what Serverless used…" },
};

/** The tracker's two lines, from the steps read so far, the one being read, and whether it failed. */
export function stepLines(done: StoreListStep[], reading: StoreListStep | null, failed: boolean): StoreStepLine[] {
  return STORE_STEPS.map((step) => {
    let state: StepState = "waiting";
    if (done.includes(step)) state = "done";
    else if (step === reading) state = failed ? "failed" : "reading";
    return { step, ...STEP_WORDS[step], state };
  });
}

/** The localStorage key the last list is kept under, and the most characters of one kept there. */
export const REMEMBERED_KEY = "aa-ol:default";
export const REMEMBER_MOST_CHARS = 2_000_000;

/** A list kept in localStorage, or null when there's none or it isn't one (an older page's, or cut short). */
export function parseRemembered(text: string | null): StoreListing | null {
  if (!text) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  const listing = value as Partial<StoreListing> | null;
  const isListing =
    Array.isArray(listing?.stores) && Array.isArray(listing?.steps) && typeof listing?.read_at === "string";
  return isListing ? (listing as StoreListing) : null;
}

/** What the list says when a view or search keeps nothing. */
export function emptyWords(listing: StoreListing, text: string, chip: string): string {
  const region = listing.region || "this region";
  if (!listing.stores.length)
    return `No Serverless collection or domain in ${region}. They're regional, so check the region first.`;
  if (text) return `None matches '${text}'${chip === "all" ? "" : " in this view"}.`;
  if (chip === "attention") return "Nothing is worth a look from its settings. A page looks inside its indexes.";
  return "None in this view.";
}
