/**
 * What API Gateway's API list does with the APIs it read, none of it asking AWS: the views that keep some of them
 * (all, failing, open to anyone, near their time limit, no access log, not used) and how many each keeps, the search
 * (every word in the name, ID, kind, stages, who may call it or the functions it calls), the order a click on a column
 * sorts by, the numbers in words, how close each API's slowest calls come to API Gateway's time limit, the API the
 * banner leads with and where its button goes, and the address of each step's read and of the page itself. Step
 * Functions' state machine list (machineList.ts) is its model.
 */

import type { ApiList, ApiListStep, ListedApi } from "../api/apiList";
import { API_LIST_PAGE, APIGATEWAY, apiPage, apiPageForAction } from "./apiPage";
import { type DayWindow, dayQuery } from "./dayWindow";
import { monthlyMoney, runTime, type StepState, shortCount, tookWords } from "./functionList";
import { matchesTyped } from "./pasted";
import { routeFor } from "./route";

export type { StepState };
export { monthlyMoney, runTime, shortCount, tookWords };

export const API_STEPS: ApiListStep[] = ["list", "numbers"];

/** Past this share of API Gateway's time limit, an API's slowest calls are a little more load away from 504s. */
export const NEAR_LIMIT_SHARE = 0.8;
/** Past this share, the meter says the seconds to spare rather than the share. */
const SPARE_WORDS_SHARE = 0.75;
/** Past this share, the meter is amber. */
const WARN_LIMIT_SHARE = 0.4;
const PERCENT = 100;
const MS_PER_SECOND = 1000;

/** A view of the list: what it says, which APIs it keeps, and whether it's offered only when it keeps one. */
export interface ApiChip {
  key: string;
  label: string;
  tone: string;
  keeps: (api: ListedApi) => boolean;
  onlyWhenAny?: boolean;
}

/** The share of API Gateway's time limit its slowest 5% of calls take, or null before it's known. */
export function limitShare(api: ListedApi): number | null {
  if (api.p95_ms === null || !api.limit_ms) return null;
  return api.p95_ms / api.limit_ms;
}

/** Whether its server errors are what the server calls failing. */
export function isFailing(api: ListedApi): boolean {
  return api.status === "Failing";
}

/** Whether some route answers anyone with the URL. */
export function isOpen(api: ListedApi): boolean {
  return api.open_routes > 0;
}

/** Whether its slowest calls take NEAR_LIMIT_SHARE of API Gateway's time limit or more. */
export function isNearLimit(api: ListedApi): boolean {
  return (limitShare(api) ?? 0) >= NEAR_LIMIT_SHARE;
}

/** Whether none of its stages keeps an access log. */
export function isUntraced(api: ListedApi): boolean {
  return api.stages.length > 0 && !api.has_access_log;
}

/** Whether no one called it in the list's days while a stage is still deployed. */
export function isUnused(api: ListedApi): boolean {
  return api.requests === 0 && api.stages.length > 0;
}

export const API_CHIPS: ApiChip[] = [
  { key: "all", label: "All", tone: "", keeps: () => true },
  { key: "failing", label: "Failing", tone: "bad", keeps: isFailing, onlyWhenAny: true },
  { key: "open", label: "Open to anyone", tone: "bad", keeps: isOpen, onlyWhenAny: true },
  { key: "slow", label: "Near time limit", tone: "warn", keeps: isNearLimit, onlyWhenAny: true },
  { key: "nologs", label: "No access log", tone: "warn", keeps: isUntraced, onlyWhenAny: true },
  { key: "unused", label: "Not used", tone: "idle", keeps: isUnused, onlyWhenAny: true },
];

/** The views worth offering: every one but those that keep nothing, the one picked always. */
export function offeredChips(counts: Record<string, number>, picked: string): ApiChip[] {
  return API_CHIPS.filter((chip) => !chip.onlyWhenAny || (counts[chip.key] ?? 0) > 0 || chip.key === picked);
}

/** The view a key names, All for one there isn't. */
export function chipOf(key: string): ApiChip {
  return API_CHIPS.find((chip) => chip.key === key) ?? (API_CHIPS[0] as ApiChip);
}

/** How many APIs each view keeps, by its key. */
export function chipCounts(apis: ListedApi[]): Record<string, number> {
  return Object.fromEntries(API_CHIPS.map((chip) => [chip.key, apis.filter(chip.keeps).length]));
}

/** How many APIs are worth a look: any whose status isn't healthy, not used or still being read. */
export function worthALook(apis: ListedApi[]): number {
  return apis.filter((api) => api.tone === "bad" || api.tone === "warn").length;
}

function searchedText(api: ListedApi): string {
  return [api.name, api.id, api.kind_label, api.description, api.auth, ...api.stages, ...api.functions].join(" ");
}

/** Whether every word of `text` is in the name, ID, kind, description, stages, who may call it or its functions. */
export function matchesSearch(api: ListedApi, text: string): boolean {
  return matchesTyped({ service: APIGATEWAY, names: [api.name, api.id], text: searchedText(api) }, text);
}

/** The columns a click sorts by. */
export type ApiSortColumn = "problems" | "name" | "calls" | "errors" | "slowest" | "cost";

/** The order the list is in: the column, and whether largest (worst) first. */
export interface ApiSorting {
  column: ApiSortColumn;
  descending: boolean;
}

export const FIRST_SORT: ApiSorting = { column: "problems", descending: true };

function compareRanks(one: number[], other: number[]): number {
  for (let index = 0; index < Math.max(one.length, other.length); index++) {
    const difference = (one[index] ?? 0) - (other[index] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

function columnValue(api: ListedApi, column: ApiSortColumn): number | null {
  if (column === "calls") return api.requests;
  if (column === "errors") return api.rate_5xx;
  if (column === "slowest") return limitShare(api);
  if (column === "cost") return api.monthly_cost;
  return null;
}

function isRanked(column: ApiSortColumn): boolean {
  return column === "name" || column === "problems";
}

function compareBy(column: ApiSortColumn): (one: ListedApi, other: ListedApi) => number {
  if (column === "name") return (one, other) => one.name.localeCompare(other.name);
  if (column === "problems") return (one, other) => compareRanks(one.rank, other.rank);
  return (one, other) => (columnValue(one, column) ?? 0) - (columnValue(other, column) ?? 0);
}

/** The APIs in the order asked, ties by name; one with nothing for the column goes last either way. */
export function sortApis(apis: ListedApi[], sorting: ApiSorting): ListedApi[] {
  const compare = compareBy(sorting.column);
  const direction = sorting.descending ? -1 : 1;
  const isUnread = (api: ListedApi) => !isRanked(sorting.column) && columnValue(api, sorting.column) === null;
  return [...apis].sort((one, other) => {
    const unread = Number(isUnread(one)) - Number(isUnread(other));
    if (unread) return unread;
    return direction * compare(one, other) || one.name.localeCompare(other.name);
  });
}

/** The order after a click on `column`: the other way when it's the one sorted by, else name A to Z, the rest largest first. */
export function nextSorting(sorting: ApiSorting, column: ApiSortColumn): ApiSorting {
  if (sorting.column === column) return { column, descending: !sorting.descending };
  return { column, descending: column !== "name" };
}

/** The APIs the view and the search keep, in the order asked. */
export function shownApis(
  apis: ListedApi[],
  options: { chip: string; text: string; sorting: ApiSorting },
): ListedApi[] {
  const chip = chipOf(options.chip);
  const kept = apis.filter((api) => chip.keeps(api) && matchesSearch(api, options.text));
  return sortApis(kept, options.sorting);
}

/** A share of calls: '2.9%', '<0.1%' for a few in many, '0.0%' for none, '—' with no calls. */
export function shareWords(rate: number | null): string {
  if (rate === null) return "—";
  const percent = rate * PERCENT;
  if (percent > 0 && percent < 0.1) return "<0.1%";
  return `${percent.toFixed(1)}%`;
}

/** The server-error share's tone: red once it's failing, amber for a few. */
export function errorTone(api: ListedApi): string {
  if (isFailing(api)) return "bad";
  return api.rate_5xx !== null && api.rate_5xx >= 1 / PERCENT / 4 ? "warn" : "";
}

/** How close its slowest calls come to the limit, as the meter draws it: the fill's share, tone and words. */
export interface LimitMeter {
  share: number;
  tone: string;
  /** The time its slowest 5% of calls take: '24 s', '95 ms'. */
  took: string;
  /** '5 s to spare' close to the limit, else '4% of it'. */
  words: string;
}

/** The meter for an API with calls; null for a WebSocket API (a message has no time limit) or one with none. */
export function limitMeter(api: ListedApi): LimitMeter | null {
  const share = limitShare(api);
  if (api.kind === "WEBSOCKET" || share === null || api.p95_ms === null) return null;
  let tone = "";
  if (share >= SPARE_WORDS_SHARE) tone = "bad";
  else if (share >= WARN_LIMIT_SHARE) tone = "warn";
  const spare = Math.max(0, Math.round((api.limit_ms - api.p95_ms) / MS_PER_SECOND));
  const words = share >= SPARE_WORDS_SHARE ? `${spare} s to spare` : `${Math.round(share * PERCENT)}% of it`;
  return { share: Math.min(1, share), tone, took: runTime(api.p95_ms), words };
}

/** What the slowest-calls cell says when there's no meter: why there's none. */
export function noMeterWords(api: ListedApi): string {
  if (api.kind === "WEBSOCKET") return "no time limit";
  return "—";
}

/** One day's bar in the calls column: its height and its server errors' height, each 0 to 1 of the busiest day. */
export interface DayBar {
  calls: number;
  failed: number;
}

/** The smallest share a day with any calls (or errors) is drawn at, so a quiet day still shows. */
const LEAST_BAR = 0.08;
/** Server errors are drawn this many times taller than their share of the day, so 1% shows. */
const FAILED_SCALE = 8;

/** The calls column's bars, a day each, the busiest day full height; [] before the numbers are read. */
export function dayBars(trend: [number, number][]): DayBar[] {
  const busiest = Math.max(1, ...trend.map(([calls]) => calls));
  return trend.map(([calls, failed]) => {
    const height = calls ? Math.max(LEAST_BAR, calls / busiest) : 0;
    const failedHeight = failed ? Math.min(height, Math.max(LEAST_BAR, (failed / busiest) * FAILED_SCALE)) : 0;
    return { calls: height, failed: failedHeight };
  });
}

/** The API the banner leads with: the first, in problems-first order, with a warning; undefined with none. */
export function leadingApi(apis: ListedApi[]): ListedApi | undefined {
  return sortApis(apis, FIRST_SORT).find((api) => api.findings.some((finding) => finding.level === "warn"));
}

/** Where the banner's button goes: the tab its first warning's call names, else the API's page. */
export function bannerTarget(api: ListedApi): string {
  const warning = api.findings.find((finding) => finding.level === "warn");
  for (const action of warning?.actions ?? []) {
    const target = apiPageForAction([api.name, api.id], action);
    if (target) return target;
  }
  return apiPage(api.name);
}

/** The step to read after the ones done, or null once every step is. */
export function nextStep(listing: ApiList): ApiListStep | null {
  return API_STEPS.find((step) => !listing.steps.includes(step)) ?? null;
}

/** What the list's line says while a step is being read. */
export const READING_WORDS: Record<ApiListStep, string> = {
  list: "Listing the APIs and reading their stages, routes and authorizers…",
  numbers: "Reading their calls, errors and times from CloudWatch…",
};

/** GET /api/apigateway/apis for a step. */
export function listAddress(step: ApiListStep, refresh = false, days?: DayWindow): string {
  const query = new URLSearchParams({ step });
  if (refresh) query.set("refresh", "true");
  if (days) for (const [key, value] of Object.entries(dayQuery(days))) query.set(key, value);
  return `api/${APIGATEWAY}/apis?${query.toString()}`;
}

/** The list page's address. */
export function listPage(): string {
  return routeFor(APIGATEWAY, API_LIST_PAGE, {});
}

/** One step in the tracker over the list: what it reads, in a few words, and where it stands. */
export interface ApiStepLine {
  step: ApiListStep;
  label: string;
  state: StepState;
}

export const STEP_LABELS: Record<ApiListStep, string> = {
  list: "APIs, routes, stages",
  numbers: "Calls, errors, times",
};

/** The tracker's two lines, from the steps read so far, the one being read, and whether it failed. */
export function stepLines(done: ApiListStep[], reading: ApiListStep | null, failed: boolean): ApiStepLine[] {
  return API_STEPS.map((step) => {
    let state: StepState = "waiting";
    if (done.includes(step)) state = "done";
    else if (step === reading) state = failed ? "failed" : "reading";
    return { step, label: STEP_LABELS[step], state };
  });
}

/** The localStorage key the last list is kept under. */
export const REMEMBERED_KEY = "aa-al:default";

/** The most characters of a list kept in localStorage: a bigger one is read again each visit instead. */
export const REMEMBER_MOST_CHARS = 2_000_000;

/** A list kept in localStorage, or null when there's none or it isn't one (an older page's, or cut short). */
export function parseRemembered(text: string | null): ApiList | null {
  if (!text) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  const listing = value as Partial<ApiList> | null;
  const isListing =
    Boolean(listing) &&
    Array.isArray(listing?.apis) &&
    Array.isArray(listing?.steps) &&
    typeof listing?.read_at === "string";
  return isListing ? (listing as ApiList) : null;
}

/** The region's APIs in a line, the most common kind first: '3 REST, 2 HTTP, 1 WebSocket'. */
export function kindsWords(apis: ListedApi[]): string {
  const counts = new Map<string, number>();
  for (const api of apis) counts.set(api.kind_label, (counts.get(api.kind_label) ?? 0) + 1);
  const most = [...counts.entries()].sort(
    ([oneKind, one], [otherKind, other]) => other - one || oneKind.localeCompare(otherKind),
  );
  return most.map(([kind, count]) => `${count} ${kind}`).join(", ");
}

/** What the list says when a view or search keeps nothing. */
export function emptyWords(listing: ApiList, text: string, chip: string): string {
  if (!listing.apis.length) return `No APIs in ${listing.region || "this region"}.`;
  if (text) return `No API matches '${text}'${chip === "all" ? "" : " in this view"}.`;
  return "No API in this view.";
}
