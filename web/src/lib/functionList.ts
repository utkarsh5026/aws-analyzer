/**
 * What Lambda's function list does with the functions it read, none of it asking AWS: each one's status in a word or
 * two, the views that keep some of them (all, worth a look, healthy) and how many each keeps, the search (every word
 * in the name, description, runtime or triggers), the order a click on a column sorts by, the numbers in words, the
 * facts shown at a glance, and the address of each step's read, of Analyze's read and of the page itself.
 */

import type { FunctionList, ListedFunction, ListStep } from "../api/functions";
import { changedAgo } from "./ago";
import { type DayWindow, dayLimits, dayQuery, inDays, isOver, shortDays } from "./dayWindow";
import { matchesTyped } from "./pasted";
import { EVERY_REGION } from "./regions";
import { routeFor } from "./route";

export const LAMBDA = "lambda_functions";
export const LIST_PAGE = "list";
/** The days the list and a function's Overview can read. */
export const LIST_DAY_LIMITS = dayLimits("calendar", 30, 90);
export { EVERY_REGION };
export const STEPS: ListStep[] = ["list", "numbers", "extras"];

/** A view of the list: what it says, which functions it keeps, and whether it's offered only when it keeps one. */
export interface FunctionChip {
  key: string;
  label: string;
  tone: string;
  keeps: (fn: ListedFunction) => boolean;
  onlyWhenAny?: boolean;
}

const ENDED_RUNTIMES = new Set(["deprecated", "blocked"]);
const ENDING_RUNTIMES = new Set(["ending"]);

/** Whether a function needs nothing: its numbers are read, CloudWatch says it's fine and nothing is warned about. */
export function isHealthy(fn: ListedFunction): boolean {
  return fn.calls !== null && fn.tone === "ok" && fn.warnings === 0;
}

/** Whether a function is worth a look: its numbers are read and it isn't healthy. */
export function isWorthALook(fn: ListedFunction): boolean {
  return fn.calls !== null && !isHealthy(fn);
}

/** Whether a function's runtime is past end of support or loses it soon. */
export function isOnOldRuntime(fn: ListedFunction): boolean {
  return ENDED_RUNTIMES.has(fn.runtime_state) || ENDING_RUNTIMES.has(fn.runtime_state);
}

export const OLD_RUNTIME_CHIP = "old";
export const CAN_SAVE_CHIP = "save";

/** What AWS Compute Optimizer says a function would save a month on a smaller size, or 0. */
export function suggestedSaving(fn: ListedFunction): number {
  return fn.suggestion?.monthly_saving ?? 0;
}

/** Whether AWS suggests a smaller size that saves money. */
export function canSave(fn: ListedFunction): boolean {
  return suggestedSaving(fn) > 0;
}

export const FUNCTION_CHIPS: FunctionChip[] = [
  { key: "all", label: "All", tone: "", keeps: () => true },
  { key: "attention", label: "Worth a look", tone: "warn", keeps: isWorthALook },
  { key: "healthy", label: "Healthy", tone: "ok", keeps: isHealthy },
  { key: OLD_RUNTIME_CHIP, label: "Old runtime", tone: "warn", keeps: isOnOldRuntime, onlyWhenAny: true },
  { key: CAN_SAVE_CHIP, label: "Can save", tone: "ok", keeps: canSave, onlyWhenAny: true },
];

/** The views worth offering: every one but those that keep nothing, the one picked always. */
export function offeredChips(counts: Record<string, number>, picked: string): FunctionChip[] {
  return FUNCTION_CHIPS.filter((chip) => !chip.onlyWhenAny || (counts[chip.key] ?? 0) > 0 || chip.key === picked);
}

/** A function's status in a word or two, and the tone of its pill: 'bad', 'warn', 'ok', 'idle' or '' (not read). */
export interface FunctionStatus {
  label: string;
  tone: string;
}

/**
 * What a line says about a function, the worst first: failing, not called at all, its runtime ended or ending, a
 * warning, else healthy. Before CloudWatch's numbers are in, only an ended runtime can be told.
 */
export function functionStatus(fn: ListedFunction): FunctionStatus {
  if (fn.tone === "bad") return { label: "Failing", tone: "bad" };
  if (fn.tone === "idle") return { label: "Not used", tone: "idle" };
  if (ENDED_RUNTIMES.has(fn.runtime_state)) return { label: "Runtime ended", tone: "warn" };
  if (fn.calls === null) return { label: "Reading", tone: "" };
  if (ENDING_RUNTIMES.has(fn.runtime_state)) return { label: "Runtime ending", tone: "warn" };
  if (fn.tone === "warn" || fn.warnings > 0) return { label: "Worth a look", tone: "warn" };
  return { label: "Healthy", tone: "ok" };
}

/** The view a key names, All for one there isn't. */
export function chipOf(key: string): FunctionChip {
  return FUNCTION_CHIPS.find((chip) => chip.key === key) ?? (FUNCTION_CHIPS[0] as FunctionChip);
}

/** How many functions each view keeps, by its key. */
export function chipCounts(functions: ListedFunction[]): Record<string, number> {
  return Object.fromEntries(FUNCTION_CHIPS.map((chip) => [chip.key, functions.filter(chip.keeps).length]));
}

function searchedText(fn: ListedFunction): string {
  return [fn.name, fn.description, fn.runtime_label, fn.region, ...fn.triggers].join(" ");
}

/** Whether every word of `text` is in the function's name, description, runtime, region or triggers. */
export function matchesSearch(fn: ListedFunction, text: string): boolean {
  return matchesTyped({ service: LAMBDA, names: [fn.name], region: fn.region, text: searchedText(fn) }, text);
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

/** The functions the view and the search keep, in the order asked. */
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

/** The saving under a function's cost: "AWS: −$31.20" when AWS suggests a smaller size, else "". */
export function savingLine(fn: ListedFunction): string {
  const saving = suggestedSaving(fn);
  return saving > 0 ? `AWS: −${monthlyMoney(saving)}` : "";
}

const DAY_MS = 86_400_000;

/** When a function was last called, by UTC day as CloudWatch counts: 'today', 'yesterday', '3d ago', 'not in 30d'. */
export function lastCalled(fn: ListedFunction, days: DayWindow, now = Date.now()): string {
  if (fn.calls === null) return "";
  if (!fn.last_called) return isOver(days, new Date(now)) ? `not ${inDays(days)}` : `not in ${days.days}d`;
  const today = Math.floor(now / DAY_MS);
  const back = today - Math.floor(Date.parse(fn.last_called) / DAY_MS);
  if (back <= 0) return "today";
  return back === 1 ? "yesterday" : `${back}d ago`;
}

/** One fact about a function, shown at a glance beside the list. */
export interface GlanceFact {
  label: string;
  value: string;
}

/**
 * The six facts a picked function shows before anything more is read, all from the list: its memory, timeout, when it
 * was last deployed, and over the list's days its calls, average run and cost a month.
 */
export function glanceFacts(fn: ListedFunction, days: DayWindow, now = Date.now()): GlanceFact[] {
  return [
    { label: "Memory", value: `${fn.memory_mb.toLocaleString("en-US")} MB` },
    { label: "Timeout", value: `${fn.timeout_s} s` },
    { label: "Last deploy", value: changedAgo(fn.last_modified, now) || "—" },
    { label: `Calls, ${shortDays(days)}`, value: shortCount(fn.calls) },
    { label: "Avg run", value: runTime(fn.avg_ms) },
    { label: "Cost / month", value: monthlyMoney(fn.monthly_cost) },
  ];
}

/** GET of a function's page, what Analyze reads: its settings, triggers, numbers and findings. */
export function analyzeAddress(name: string, days: DayWindow): string {
  const query = new URLSearchParams(dayQuery(days));
  return `api/${LAMBDA}/functions/${encodeURIComponent(name)}?${query.toString()}`;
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
export function listAddress(region: string, step: ListStep, refresh = false, days?: DayWindow): string {
  const query = new URLSearchParams({ step });
  if (region) query.set("region", region);
  if (refresh) query.set("refresh", "true");
  if (days) for (const [key, value] of Object.entries(dayQuery(days))) query.set(key, value);
  return `api/${LAMBDA}/functions?${query.toString()}`;
}

/** The list page's address, for a region ('' the server's own), on the days written as `window`. */
export function listPage(region = "", window: Record<string, string> = {}): string {
  return routeFor(LAMBDA, LIST_PAGE, region ? { region, ...window } : window);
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
