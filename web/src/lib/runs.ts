/**
 * What the Logs tab of a function's page does with the runs it read, none of it asking AWS: the chips that keep some
 * of them (failed, timed out, cold starts) and how many each keeps, a run's numbers in words, the address of the
 * read itself, and the runs a live stream brings merged into them.
 */

import type { RunField, RunGroup, RunInfo, RunsPage } from "../api/types";
import { type MenuGroup, oneGroup, plainOption, withPicked } from "./menu";

/** A chip over the runs: what it says, and which runs it keeps. */
export interface RunChip {
  key: string;
  label: string;
  keeps: (run: RunInfo) => boolean;
}

export const FAILING = new Set(["failed", "timeout"]);
const MS_PER_SECOND = 1000;
const SECONDS_SHOWN_FROM_MS = 1000;

export const RUN_CHIPS: RunChip[] = [
  { key: "all", label: "All", keeps: () => true },
  { key: "failed", label: "Failed", keeps: (run) => FAILING.has(run.status) },
  { key: "timeout", label: "Timed out", keeps: (run) => run.status === "timeout" },
  { key: "logged", label: "Logged an error", keeps: (run) => run.status === "logged" },
  { key: "cold", label: "Cold starts", keeps: (run) => run.cold },
];

/** The chip a key names, All for one there isn't. */
export function chipOf(key: string): RunChip {
  return RUN_CHIPS.find((chip) => chip.key === key) ?? (RUN_CHIPS[0] as RunChip);
}

/** How many runs each chip keeps, by its key. */
export function chipCounts(runs: RunInfo[]): Record<string, number> {
  return Object.fromEntries(RUN_CHIPS.map((chip) => [chip.key, runs.filter(chip.keeps).length]));
}

/** A run time in words: '850 ms', '5.70 s', '—' when the run hasn't ended. */
export function runTime(ms: number | null): string {
  if (ms === null) return "—";
  if (ms < SECONDS_SHOWN_FROM_MS) return `${Math.round(ms)} ms`;
  return `${(ms / MS_PER_SECOND).toFixed(2)} s`;
}

/** Memory used against what it had: '312 of 1,024 MB', '' until the run has ended. */
export function memoryUsed(run: RunInfo): string {
  if (run.max_memory_mb === null || run.memory_mb === null) return "";
  return `${run.max_memory_mb.toLocaleString("en-US")} of ${run.memory_mb.toLocaleString("en-US")} MB`;
}

/** What a run's line in the list says after its numbers: what made it fail, else its first line of its own. */
export function runSummary(run: RunInfo): string {
  if (run.error) return run.error.summary;
  const own = run.lines.find((line) => !/^(START|END|REPORT|INIT_START)\b/.test(line.text));
  return own?.text ?? "";
}

/**
 * The read the tab asks for: GET /api/lambda_functions/runs with the function, the time (`time`, the TimePicker's
 * readArgs: since=, until= or days=; none for the server's own, the last hour or a day for a request ID), the search,
 * the condition beside it (`where`) and how many log lines to go through (`lines`).
 */
export function runsAddress(
  name: string,
  options: {
    time: Record<string, string>;
    search: string;
    request: string;
    sort?: string;
    group?: string;
    where?: string;
    lines?: string;
  },
): string {
  const query = new URLSearchParams({ name, ...options.time });
  if (options.request) query.set("request_id", options.request);
  else if (options.search) query.set("search", options.search);
  if (options.where && !options.request) query.set("where", options.where);
  if (options.lines) query.set("lines", options.lines);
  if (options.sort) query.set("sort", options.sort);
  if (options.group) query.set("group_by", options.group);
  return `api/lambda_functions/runs?${query.toString()}`;
}

/** A way to order the runs: what the menu says, and the field the server sorts by ('' for newest first). */
export interface RunOrder {
  label: string;
  sort: string;
}

/** A field to sum the runs up by: what the menu says, and the field ('' for no grouping). */
export interface RunGrouping {
  label: string;
  field: string;
}

const LAMBDA_ORDERS: RunOrder[] = [
  { label: "Newest first", sort: "" },
  { label: "Oldest first", sort: "started" },
  { label: "Longest first", sort: "-duration" },
  { label: "Most memory first", sort: "-memory" },
  { label: "Slowest start first", sort: "-init" },
];

const LAMBDA_GROUPINGS: RunGrouping[] = [
  { label: "No grouping", field: "" },
  { label: "Error type", field: "error_type" },
  { label: "How it ended", field: "status" },
  { label: "Version", field: "version" },
  { label: "Hour", field: "hour" },
  { label: "Day", field: "day" },
  { label: "Cold or warm", field: "cold" },
];

/** The fields the function logs itself (path, query.region, event.*) that some run has. */
export function loggedFields(fields: RunField[]): RunField[] {
  return fields.filter((field) => field.logged && field.runs > 0);
}

/**
 * What the search did as a query, in a sentence: how many runs it kept, why it couldn't be read, or which field no run
 * has (with the one meant). '' when the search was words.
 */
export function queryNote(page: RunsPage): string {
  const query = page.query;
  if (!query) return "";
  if (query.problem) return `Not read as a query: ${query.problem}`;
  const missing = query.unknown[0];
  if (missing) {
    const meant = missing.meant ? `: did you mean ${missing.meant}?` : ": see Fields for the ones they have.";
    return `No run has a field ${missing.field}${meant}`;
  }
  const runs = query.read === 1 ? "run" : "runs";
  return `Query: ${query.kept} of ${query.read} ${runs} match ${query.text}.`;
}

/** The runs of the group picked (its value), all of them when none is. */
export function groupRuns(runs: RunInfo[], groups: RunGroup[], picked: string): RunInfo[] {
  const group = groups.find((each) => each.value === picked);
  if (!group) return runs;
  const keys = new Set(group.keys);
  return runs.filter((run) => keys.has(run.key));
}

/** The text a field adds to the search box: the box with the field after it, an `and` between when it held a query. */
export function withField(typed: string, field: string): string {
  const before = typed.trim();
  if (!before) return `${field} `;
  return `${before} and ${field} `;
}

/** The live stream the Logs tab follows: GET /api/live/lambda_functions/lines for the function. */
export function liveAddress(name: string): string {
  return `api/live/lambda_functions/lines?${new URLSearchParams({ name }).toString()}`;
}

function newestFirst(left: RunInfo, right: RunInfo): number {
  return Date.parse(right.start) - Date.parse(left.start);
}

/**
 * The runs read with the runs a live sample brought: a run of the same key is replaced (it came again whole, with its
 * new lines), a new one added, newest first. A run that came with fewer lines than the one held is only a part of it,
 * or older than a read made since, so the one held stays.
 */
export function mergeRuns(runs: RunInfo[], fresh: RunInfo[]): RunInfo[] {
  if (!fresh.length) return runs;
  const byKey = new Map(runs.map((run) => [run.key, run]));
  for (const run of fresh) {
    const held = byKey.get(run.key);
    if (!held || run.lines.length >= held.lines.length) byKey.set(run.key, run);
  }
  return [...byKey.values()].sort(newestFirst);
}

const LOGGED_TITLE = "Fields it logs";
const LARGEST_FIRST = "largest first";

/** The Sort menu's groups: Lambda's own numbers, then the fields the function logs. */
export function orderMenu(fields: RunField[], current: string): MenuGroup[] {
  const own = LAMBDA_ORDERS.map((order) => plainOption(order.sort, order.label));
  const logged = loggedFields(fields).map((field) => ({
    ...plainOption(`-${field.name}`, field.name),
    isName: true,
    short: `${field.name}, ${LARGEST_FIRST}`,
  }));
  const groups = [...oneGroup(own), { title: `${LOGGED_TITLE}, ${LARGEST_FIRST}`, options: logged }];
  return withPicked(
    groups.filter((group) => group.options.length),
    current,
  );
}

function countedRuns(runs: number): string {
  return `${runs} ${runs === 1 ? "run" : "runs"}`;
}

/** The Group by menu's groups: none, what Lambda records, then the fields the function logs, each with its runs. */
export function groupingMenu(fields: RunField[], current: string): MenuGroup[] {
  const own = LAMBDA_GROUPINGS.map((grouping) => plainOption(grouping.field, grouping.label));
  const logged = loggedFields(fields).map((field) => ({
    ...plainOption(field.name, field.name, countedRuns(field.runs)),
    isName: true,
  }));
  const groups = [
    ...oneGroup(own.filter((option) => !option.value)),
    ...oneGroup(own.filter((option) => option.value)),
    { title: LOGGED_TITLE, options: logged },
  ];
  return withPicked(
    groups.filter((group) => group.options.length),
    current,
  );
}
