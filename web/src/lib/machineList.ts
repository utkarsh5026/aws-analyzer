/**
 * What Step Functions' state machine list does with the state machines it read, none of it asking AWS: each one's
 * status in a word or two, the views that keep some of them (all, worth a look, healthy, Express, logging off, not
 * run) and how many each keeps, the search (every word in the name, description, type or the functions it calls),
 * the order a click on a column sorts by, the numbers in words, the facts shown at a glance, and the address of each
 * step's read, of Analyze's read and of the page itself. Lambda's function list (functionList.ts) is its model.
 */

import type { ListedMachine, MachineList, MachineListStep } from "../api/machines";
import { changedAgo } from "./ago";
import { type DayWindow, dayQuery, inDays, shortDays } from "./dayWindow";
import { type GlanceFact, monthlyMoney, runTime, type StepState, shortCount, tookWords } from "./functionList";
import { MACHINES_PAGE, STEPFUNCTIONS, shareWords } from "./machinePage";
import { matchesTyped } from "./pasted";
import { routeFor } from "./route";

export type { GlanceFact, StepState };
export { monthlyMoney, runTime, shortCount, tookWords };

export const MACHINE_STEPS: MachineListStep[] = ["list", "numbers"];

/** A view of the list: what it says, which state machines it keeps, and whether it's offered only when it keeps one. */
export interface MachineChip {
  key: string;
  label: string;
  tone: string;
  keeps: (machine: ListedMachine) => boolean;
  onlyWhenAny?: boolean;
}

/** Whether a state machine needs nothing: its numbers are read, they're fine and nothing is warned about. */
export function isHealthy(machine: ListedMachine): boolean {
  return machine.started !== null && machine.tone === "ok" && machine.warnings === 0;
}

/** Whether a state machine is worth a look: its numbers are read and it isn't healthy or simply unused. */
export function isWorthALook(machine: ListedMachine): boolean {
  if (machine.started === null || isHealthy(machine)) return false;
  return machine.tone !== "idle" || machine.warnings > 0;
}

/** Whether a state machine is an Express workflow. */
export function isExpress(machine: ListedMachine): boolean {
  return machine.type === "EXPRESS";
}

/** Whether a state machine keeps no execution logs (and was described, so that's known). */
export function hasLoggingOff(machine: ListedMachine): boolean {
  return machine.log_level === "OFF";
}

/** Whether no execution started in the list's days. */
export function isNotRun(machine: ListedMachine): boolean {
  return machine.started === 0;
}

export const MACHINE_CHIPS: MachineChip[] = [
  { key: "all", label: "All", tone: "", keeps: () => true },
  { key: "attention", label: "Worth a look", tone: "warn", keeps: isWorthALook },
  { key: "healthy", label: "Healthy", tone: "ok", keeps: isHealthy },
  { key: "express", label: "Express", tone: "", keeps: isExpress, onlyWhenAny: true },
  { key: "nologs", label: "Logging off", tone: "warn", keeps: hasLoggingOff, onlyWhenAny: true },
  { key: "notrun", label: "Not run", tone: "idle", keeps: isNotRun, onlyWhenAny: true },
];

/** The views worth offering: every one but those that keep nothing, the one picked always. */
export function offeredChips(counts: Record<string, number>, picked: string): MachineChip[] {
  return MACHINE_CHIPS.filter((chip) => !chip.onlyWhenAny || (counts[chip.key] ?? 0) > 0 || chip.key === picked);
}

/** The view a key names, All for one there isn't. */
export function chipOf(key: string): MachineChip {
  return MACHINE_CHIPS.find((chip) => chip.key === key) ?? (MACHINE_CHIPS[0] as MachineChip);
}

/** How many state machines each view keeps, by its key. */
export function chipCounts(machines: ListedMachine[]): Record<string, number> {
  return Object.fromEntries(MACHINE_CHIPS.map((chip) => [chip.key, machines.filter(chip.keeps).length]));
}

/** A state machine's status in a word or two, and the tone of its pill: 'bad', 'warn', 'ok', 'idle' or ''. */
export interface MachineStatus {
  label: string;
  tone: string;
}

/**
 * What a line says about a state machine, the worst first: failing (or not describable), not run at all, a warning,
 * else healthy. Before CloudWatch's numbers are in, only what its definition says can be told.
 */
export function machineStatus(machine: ListedMachine): MachineStatus {
  if (machine.describe_error) return { label: "Can't read", tone: "bad" };
  if (machine.tone === "bad") return { label: "Failing", tone: "bad" };
  if (machine.tone === "idle" && machine.warnings === 0) return { label: "Not run", tone: "idle" };
  if (machine.tone === "warn" || machine.warnings > 0) return { label: "Worth a look", tone: "warn" };
  if (machine.started === null) return { label: "Reading", tone: "" };
  return { label: "Healthy", tone: "ok" };
}

function searchedText(machine: ListedMachine): string {
  return [machine.name, machine.description, machine.type, ...machine.functions, ...machine.children].join(" ");
}

/** Whether every word of `text` is in the name, description, type, or the functions or state machines it calls. */
export function matchesSearch(machine: ListedMachine, text: string): boolean {
  return matchesTyped({ service: STEPFUNCTIONS, names: [machine.name], text: searchedText(machine) }, text);
}

/** The columns a click sorts by. */
export type MachineSortColumn = "problems" | "name" | "runs" | "failures" | "duration" | "cost";

/** The order the list is in: the column, and whether largest (worst) first. */
export interface MachineSorting {
  column: MachineSortColumn;
  descending: boolean;
}

export const FIRST_SORT: MachineSorting = { column: "problems", descending: true };

function compareRanks(one: number[], other: number[]): number {
  for (let index = 0; index < Math.max(one.length, other.length); index++) {
    const difference = (one[index] ?? 0) - (other[index] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

function columnValue(machine: ListedMachine, column: MachineSortColumn): number | null {
  if (column === "runs") return machine.started;
  if (column === "failures") return machine.failure_rate;
  if (column === "duration") return machine.avg_ms;
  if (column === "cost") return machine.monthly_cost;
  return null;
}

function compareBy(column: MachineSortColumn): (one: ListedMachine, other: ListedMachine) => number {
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

/** The state machines in the order asked, ties by name; one not read yet for the column goes last either way. */
export function sortMachines(machines: ListedMachine[], sorting: MachineSorting): ListedMachine[] {
  const compare = compareBy(sorting.column);
  const direction = sorting.descending ? -1 : 1;
  const isUnread = (machine: ListedMachine) =>
    sorting.column !== "name" && sorting.column !== "problems" && columnValue(machine, sorting.column) === null;
  return [...machines].sort((one, other) => {
    const unread = Number(isUnread(one)) - Number(isUnread(other));
    if (unread) return unread;
    return direction * compare(one, other) || one.name.localeCompare(other.name);
  });
}

/** The order after a click on `column`: the other way when it's the one sorted by, else name A to Z, the rest largest first. */
export function nextSorting(sorting: MachineSorting, column: MachineSortColumn): MachineSorting {
  if (sorting.column === column) return { column, descending: !sorting.descending };
  return { column, descending: column !== "name" };
}

/** The state machines the view and the search keep, in the order asked. */
export function shownMachines(
  machines: ListedMachine[],
  options: { chip: string; text: string; sorting: MachineSorting },
): ListedMachine[] {
  const chip = chipOf(options.chip);
  const kept = machines.filter((machine) => chip.keeps(machine) && matchesSearch(machine, options.text));
  return sortMachines(kept, options.sorting);
}

const PERCENT = 100;

/** The share of executions that didn't succeed: '4.0%', '<0.1%' for a few in many, '—' with none started. */
export function failureShare(machine: ListedMachine): string {
  if (machine.failure_rate === null) return machine.started === 0 ? "—" : "";
  if (machine.failure_rate === 0) return "0%";
  const percent = machine.failure_rate * PERCENT;
  return percent < 0.1 ? "<0.1%" : `${percent.toFixed(1)}%`;
}

/** How the unsuccessful executions split, in words: '42 failed, 7 timed out'; '' with none. */
export function failureSplit(machine: ListedMachine): string {
  const parts: string[] = [];
  if (machine.failed) parts.push(`${machine.failed.toLocaleString("en-US")} failed`);
  if (machine.timed_out) parts.push(`${machine.timed_out.toLocaleString("en-US")} timed out`);
  if (machine.aborted) parts.push(`${machine.aborted.toLocaleString("en-US")} aborted`);
  return parts.join(", ");
}

const TYPE_WORDS: Record<string, string> = { STANDARD: "Standard", EXPRESS: "Express" };

/** Its type in a word: 'Standard', 'Express'. */
export function typeWord(machine: ListedMachine): string {
  return TYPE_WORDS[machine.type] ?? machine.type;
}

/** Its logging in a word or two: 'Off', 'Errors only', 'All', '—' when it couldn't be described. */
export function loggingWords(machine: ListedMachine): string {
  if (machine.log_level === "ALL") return "All";
  if (machine.log_level === "ERROR") return "Errors only";
  if (machine.log_level === "FATAL") return "Fatal only";
  if (machine.log_level === "OFF") return "Off";
  return "—";
}

/**
 * The six facts a picked state machine shows before anything more is read, all from the list: its type, how many
 * states, its logging, when it was made, and over the list's days its executions, average run and cost a month.
 */
export function glanceFacts(machine: ListedMachine, days: DayWindow, now = Date.now()): GlanceFact[] {
  return [
    { label: "Type", value: typeWord(machine) },
    { label: "States", value: machine.states ? String(machine.states) : "—" },
    { label: "Logging", value: loggingWords(machine) },
    { label: "Created", value: changedAgo(machine.created, now) || "—" },
    { label: `Runs, ${shortDays(days)}`, value: shortCount(machine.started) },
    { label: "Cost / month", value: monthlyMoney(machine.monthly_cost) },
  ];
}

/** GET of a state machine's page, what Analyze reads: its verdict, numbers and findings. */
export function analyzeAddress(name: string, days: DayWindow): string {
  const query = new URLSearchParams(dayQuery(days));
  return `api/${STEPFUNCTIONS}/machines/${encodeURIComponent(name)}?${query.toString()}`;
}

/** The step to read after the ones done, or null once every step is. */
export function nextStep(listing: MachineList): MachineListStep | null {
  return MACHINE_STEPS.find((step) => !listing.steps.includes(step)) ?? null;
}

/** What the list's line says while a step is being read. */
export const READING_WORDS: Record<MachineListStep, string> = {
  list: "Listing the state machines and reading their definitions…",
  numbers: "Reading their executions, failures and run times from CloudWatch…",
};

/** GET /api/stepfunctions/machines for a step. */
export function listAddress(step: MachineListStep, refresh = false, days?: DayWindow): string {
  const query = new URLSearchParams({ step });
  if (refresh) query.set("refresh", "true");
  if (days) for (const [key, value] of Object.entries(dayQuery(days))) query.set(key, value);
  return `api/${STEPFUNCTIONS}/machines?${query.toString()}`;
}

/** The list page's address. */
export function listPage(): string {
  return routeFor(STEPFUNCTIONS, MACHINES_PAGE, {});
}

/** One step in the tracker over the list: what it reads, in a few words, and where it stands. */
export interface MachineStepLine {
  step: MachineListStep;
  label: string;
  state: StepState;
}

export const STEP_LABELS: Record<MachineListStep, string> = {
  list: "State machines",
  numbers: "Executions, failures, run times",
};

/** The tracker's two lines, from the steps read so far, the one being read, and whether it failed. */
export function stepLines(
  done: MachineListStep[],
  reading: MachineListStep | null,
  failed: boolean,
): MachineStepLine[] {
  return MACHINE_STEPS.map((step) => {
    let state: StepState = "waiting";
    if (done.includes(step)) state = "done";
    else if (step === reading) state = failed ? "failed" : "reading";
    return { step, label: STEP_LABELS[step], state };
  });
}

/** The localStorage key the region's last list is kept under. */
export function rememberedKey(region: string): string {
  return `aa-ml:${region || "default"}`;
}

/** The most characters of a list kept in localStorage: a bigger one is read again each visit instead. */
export const REMEMBER_MOST_CHARS = 2_000_000;

/** A list kept in localStorage, or null when there's none or it isn't one (an older page's, or cut short). */
export function parseRemembered(text: string | null): MachineList | null {
  if (!text) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  const listing = value as Partial<MachineList> | null;
  const isListing =
    Boolean(listing) &&
    Array.isArray(listing?.machines) &&
    Array.isArray(listing?.steps) &&
    typeof listing?.read_at === "string";
  return isListing ? (listing as MachineList) : null;
}

/** The region's totals over the list's days: executions started, the share that didn't succeed, and dollars a month. */
export interface ListTotals {
  started: number;
  unsuccessfulShare: number;
  monthlyCost: number | null;
}

/** Every state machine's numbers together, or null before CloudWatch's are in (or when none ran). */
export function listTotals(machines: ListedMachine[]): ListTotals | null {
  const counted = machines.filter((machine) => machine.started !== null);
  const started = counted.reduce((sum, machine) => sum + (machine.started ?? 0), 0);
  if (!started) return null;
  const unsuccessful = counted.reduce((sum, machine) => sum + (machine.unsuccessful ?? 0), 0);
  const costs = counted.flatMap((machine) => (machine.monthly_cost === null ? [] : [machine.monthly_cost]));
  return {
    started,
    unsuccessfulShare: unsuccessful / started,
    monthlyCost: costs.length ? costs.reduce((sum, cost) => sum + cost, 0) : null,
  };
}

/** The totals in a line's pieces: '1,204 executions in 7 days', '4.0% didn't succeed', 'about $0.31 a month'. */
export function totalWords(totals: ListTotals, days: DayWindow): string[] {
  const executions = `${totals.started.toLocaleString("en-US")} ${totals.started === 1 ? "execution" : "executions"}`;
  return [
    `${executions} ${inDays(days)}`,
    totals.unsuccessfulShare ? `${shareWords(totals.unsuccessfulShare)} didn't succeed` : "every one succeeded",
    totals.monthlyCost === null ? "" : `about ${monthlyMoney(totals.monthlyCost)} a month`,
  ].filter(Boolean);
}
