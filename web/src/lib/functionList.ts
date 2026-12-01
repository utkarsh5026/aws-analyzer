/**
 * What Lambda's function list does with the functions it read, none of it asking AWS: the chips that keep some of
 * them and how many each keeps, the search (every word in the name, description, runtime or triggers), the order a
 * click on a column sorts by, the numbers in words, and the address of each step's read and of the page itself.
 */

import type { FunctionList, ListedFunction, ListStep } from "../api/functions";
import { EVERY_REGION } from "./regions";
import { routeFor } from "./route";

export const LAMBDA = "lambda_functions";
export const LIST_PAGE = "list";
export { EVERY_REGION };
export const STEPS: ListStep[] = ["list", "numbers", "extras"];

/** A chip over the list: what it says, and which functions it keeps. */
export interface FunctionChip {
  key: string;
  label: string;
  tone: string;
  keeps: (fn: ListedFunction) => boolean;
}

const OLD_RUNTIMES = new Set(["deprecated", "blocked", "ending"]);

export const FUNCTION_CHIPS: FunctionChip[] = [
  { key: "all", label: "All", tone: "", keeps: () => true },
  { key: "attention", label: "Needs attention", tone: "warn", keeps: (fn) => fn.warnings > 0 },
  { key: "errors", label: "With errors", tone: "bad", keeps: (fn) => (fn.errors ?? 0) >= 1 },
  { key: "runtime", label: "Old runtime", tone: "warn", keeps: (fn) => OLD_RUNTIMES.has(fn.runtime_state) },
  { key: "public", label: "Public", tone: "warn", keeps: (fn) => fn.is_public },
  { key: "idle", label: "Not called", tone: "", keeps: (fn) => fn.calls === 0 },
];

/** The chip a key names, All for one there isn't. */
export function chipOf(key: string): FunctionChip {
  return FUNCTION_CHIPS.find((chip) => chip.key === key) ?? (FUNCTION_CHIPS[0] as FunctionChip);
}

/** How many functions each chip keeps, by its key. */
export function chipCounts(functions: ListedFunction[]): Record<string, number> {
  return Object.fromEntries(FUNCTION_CHIPS.map((chip) => [chip.key, functions.filter(chip.keeps).length]));
}

function searchedText(fn: ListedFunction): string {
  return [fn.name, fn.description, fn.runtime_label, fn.region, ...fn.triggers].join(" ").toLowerCase();
}

/** Whether every word of `text` is in the function's name, description, runtime, region or triggers. */
export function matchesSearch(fn: ListedFunction, text: string): boolean {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const searched = searchedText(fn);
  return words.every((word) => searched.includes(word));
}

/** The columns a click sorts by. */
export type SortColumn = "problems" | "name" | "calls" | "errors" | "duration" | "cost" | "called";

/** The order the list is in: the column, and whether largest (newest, worst) first. */
export interface Sorting {
  column: SortColumn;
  descending: boolean;
}

export const FIRST_SORT: Sorting = { column: "problems", descending: true };

function compareRanks(one: number[], other: number[]): number {
  for (let index = 0; index < Math.max(one.length, other.length); index++) {
    const difference = (one[index] ?? 0) - (other[index] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

function columnValue(fn: ListedFunction, column: SortColumn): number | null {
  if (column === "calls") return fn.calls;
  if (column === "errors") return fn.error_rate;
  if (column === "duration") return fn.avg_ms;
  if (column === "cost") return fn.monthly_cost;
  if (column === "called") return fn.last_called ? Date.parse(fn.last_called) : null;
  return null;
}

function compareBy(column: SortColumn): (one: ListedFunction, other: ListedFunction) => number {
  if (column === "name") return (one, other) => one.name.localeCompare(other.name);
  if (column === "problems") return (one, other) => compareRanks(one.rank, other.rank);
  return (one, other) => {
    const first = columnValue(one, column);
    const second = columnValue(other, column);
    if (first === second) return 0;
    if (first === null) return -1;
    if (second === null) return 1;
    return first - second;
  };
}

/** The functions in the order asked, ties by name; a function not read yet for the column goes last either way. */
export function sortFunctions(functions: ListedFunction[], sorting: Sorting): ListedFunction[] {
  const compare = compareBy(sorting.column);
  const direction = sorting.descending ? -1 : 1;
  const isUnread = (fn: ListedFunction) =>
    sorting.column !== "name" && sorting.column !== "problems" && columnValue(fn, sorting.column) === null;
  return [...functions].sort((one, other) => {
    const unread = Number(isUnread(one)) - Number(isUnread(other));
    if (unread) return unread;
    return direction * compare(one, other) || one.name.localeCompare(other.name);
  });
}

/** The order after a click on `column`: the other way when it's the one sorted by, else name A to Z, the rest largest first. */
export function nextSorting(sorting: Sorting, column: SortColumn): Sorting {
  if (sorting.column === column) return { column, descending: !sorting.descending };
  return { column, descending: column !== "name" };
}

/** The functions the chip and the search keep, in the order asked. */
export function shownFunctions(
  functions: ListedFunction[],
  options: { chip: string; text: string; sorting: Sorting },
): ListedFunction[] {
  const chip = chipOf(options.chip);
  const kept = functions.filter((fn) => chip.keeps(fn) && matchesSearch(fn, options.text));
  return sortFunctions(kept, options.sorting);
}

const THOUSAND = 1000;
const MILLION = 1_000_000;
const PERCENT = 100;
const SECOND_MS = 1000;
const SMALL_MONEY = 0.01;

/** A count in a few characters: '850', '12.4K', '3.1M'. */
export function shortCount(value: number | null): string {
  if (value === null) return "—";
  if (value >= MILLION) return `${(value / MILLION).toFixed(1)}M`;
  if (value >= 10 * THOUSAND) return `${(value / THOUSAND).toFixed(1)}K`;
  return Math.round(value).toLocaleString("en-US");
}

/** A share of calls that failed: '4.0%', '<0.1%' for a few in many, '—' with no calls. */
export function errorShare(fn: ListedFunction): string {
  if (fn.error_rate === null) return fn.calls === 0 ? "—" : "";
  if (fn.error_rate === 0) return "0%";
  const percent = fn.error_rate * PERCENT;
  return percent < 0.1 ? "<0.1%" : `${percent.toFixed(1)}%`;
}

/** A run time: '850 ms', '5.7 s'. */
export function runTime(ms: number | null): string {
  if (ms === null) return "—";
  return ms < SECOND_MS ? `${Math.round(ms)} ms` : `${(ms / SECOND_MS).toFixed(1)} s`;
}

/** Dollars a month: '$12.40', '<$0.01', '$0', '—' when not worked out yet. */
export function monthlyMoney(dollars: number | null): string {
  if (dollars === null) return "—";
  if (dollars === 0) return "$0";
  if (dollars < SMALL_MONEY) return "<$0.01";
  return `$${dollars.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const DAY_MS = 86_400_000;

/** When a function was last called, by UTC day as CloudWatch counts: 'today', 'yesterday', '3d ago', 'not in 30d'. */
export function lastCalled(fn: ListedFunction, days: number, now = Date.now()): string {
  if (fn.calls === null) return "";
  if (!fn.last_called) return `not in ${days}d`;
  const today = Math.floor(now / DAY_MS);
  const back = today - Math.floor(Date.parse(fn.last_called) / DAY_MS);
  if (back <= 0) return "today";
  return back === 1 ? "yesterday" : `${back}d ago`;
}

/** The step to read after the ones done, or null once every step is. */
export function nextStep(listing: FunctionList): ListStep | null {
  return STEPS.find((step) => !listing.steps.includes(step)) ?? null;
}

/** What the list's line says while a step is being read. */
export const READING_WORDS: Record<ListStep, string> = {
  list: "Listing the functions…",
  numbers: "Reading their calls, errors and run times from CloudWatch…",
  extras: "Reading who may call each one…",
};

/** GET /api/lambda_functions/functions for a region and step ('' the server's own region). */
export function listAddress(region: string, step: ListStep, refresh = false): string {
  const query = new URLSearchParams({ step });
  if (region) query.set("region", region);
  if (refresh) query.set("refresh", "true");
  return `api/${LAMBDA}/functions?${query.toString()}`;
}

/** The list page's address, for a region ('' the server's own). */
export function listPage(region = ""): string {
  return routeFor(LAMBDA, LIST_PAGE, region ? { region } : {});
}

/** The tallest bar of a trend, so every day's bar is drawn against it. */
export function trendPeak(trend: [number, number][]): number {
  return Math.max(0, ...trend.map(([calls]) => calls));
}

/**
 * How many functions each region holds, from the lists already read: a list of one region counts it (none too), and
 * a list of every region counts each region its functions are in. A later list replaces an earlier one's count.
 */
export function functionCounts(listings: Iterable<FunctionList>): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const listing of listings) {
    if (listing.region !== EVERY_REGION) {
      const read = listing.regions[0];
      if (read) counts[read] = listing.functions.length;
      continue;
    }
    const inEach: Record<string, number> = {};
    for (const fn of listing.functions) inEach[fn.region] = (inEach[fn.region] ?? 0) + 1;
    for (const region of listing.regions) counts[region] = inEach[region] ?? 0;
  }
  return counts;
}

/** Where a step of the list stands: read, being read, not started, or stopped by an error. */
export type StepState = "done" | "reading" | "waiting" | "failed";

/** One step in the tracker over the list: what it reads, in a few words, and where it stands. */
export interface StepLine {
  step: ListStep;
  label: string;
  state: StepState;
}

export const STEP_LABELS: Record<ListStep, string> = {
  list: "Functions",
  numbers: "Calls, errors, run times",
  extras: "Who may call each",
};

/** The tracker's three lines, from the steps read so far, the one being read, and whether it failed. */
export function stepLines(done: ListStep[], reading: ListStep | null, failed: boolean): StepLine[] {
  return STEPS.map((step) => {
    let state: StepState = "waiting";
    if (done.includes(step)) state = "done";
    else if (step === reading) state = failed ? "failed" : "reading";
    return { step, label: STEP_LABELS[step], state };
  });
}

/** A time a step took, in a few characters: '0.4 s', '12 s', '1 min 5 s'. */
export function tookWords(ms: number): string {
  const seconds = ms / SECOND_MS;
  if (seconds < 10) return `${seconds.toFixed(1)} s`;
  if (seconds < 60) return `${Math.round(seconds)} s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes} min ${Math.round(seconds % 60)} s`;
}

/** The localStorage key a region's last list is kept under ('' the server's own region). */
export function rememberedKey(region: string): string {
  return `aa-fl:${region || "default"}`;
}

/** The most characters of a list kept in localStorage: a bigger one is read again each visit instead. */
export const REMEMBER_MOST_CHARS = 2_000_000;

/** A list kept in localStorage, or null when there's none or it isn't one (an older page's, or cut short). */
export function parseRemembered(text: string | null): FunctionList | null {
  if (!text) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  const listing = value as Partial<FunctionList> | null;
  const isListing =
    Boolean(listing) &&
    Array.isArray(listing?.functions) &&
    Array.isArray(listing?.steps) &&
    typeof listing?.read_at === "string";
  return isListing ? (listing as FunctionList) : null;
}
