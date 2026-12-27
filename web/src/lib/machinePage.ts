/**
 * A Step Functions state machine's own page (`#/stepfunctions/@machine/order-pipeline`): its tabs, what colours its graph and where those colours are read, where a call in a finding goes on it, the
 * verdict's buttons, the graph's lines and arrowheads, and the words the page puts on numbers and outcomes.
 */

import type { FlowLayout, MachinePage, PageExecution, StateLine, StateMark } from "../api/stepfunctions";
import type { Action } from "../blocks/types";
import { DEFAULT_DAYS } from "./apiPage";
import { type DayWindow, dayArgs, dayQuery } from "./dayWindow";
import { asksOf, type NimAsk } from "./nimAnswers";
import { pageRoute } from "./route";

const USUAL: DayWindow = { days: DEFAULT_DAYS };
export const STEPFUNCTIONS = "stepfunctions";
export const MACHINE_KIND = "machine";
/** The State machines list's address part. */
export const MACHINES_PAGE = "machines";
export const OVERVIEW_TAB = "overview";
export const DEFINITION_TAB = "definition";
export const FAILURES_TAB = "failures";
export const START_TAB = "start";
export const PLAIN = "plain";
export const BY_EXECUTION = "execution";
export const BY_FAILURES = "failures";
export const BY_TIMINGS = "timings";
export const MOST_ZOOM = 2.5;
export const LEAST_ZOOM = 0.25;

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const PERCENT = 100;
const CORNER = 9;
const ARROW = 7;
const ARROW_HALF = 0.62;
const FIT_MARGIN = 24;

/** One tab of a state machine's page: its address, what it says, and the command whose report it is. */
export interface MachineTab {
  key: string;
  label: string;
  /** The command whose calls open it, '' for none. */
  command: string;
  about: string;
  shows: string[];
  reads: string;
}

export const MACHINE_TABS: MachineTab[] = [
  {
    key: OVERVIEW_TAB,
    label: "Overview",
    command: "state_machine",
    about: "Are its executions failing, at which state, and what do I fix first?",
    shows: ["Its flow as a graph, coloured by where executions stop", "Each state's details", "What to fix first"],
    reads: "Its definition, CloudWatch's AWS/States numbers and its newest executions",
  },
  {
    key: "executions",
    label: "Executions",
    command: "executions",
    about: "What ran lately, and how did each one go?",
    shows: [
      "Every execution as a dot by when it started and how long it took",
      "One execution inspected: its steps, tries, input and output, the path it took",
      "The Lambda run behind a failed step, and the commands to redrive it",
    ],
    reads: "ListExecutions and one execution's history, or an Express workflow's log group",
  },
  {
    key: FAILURES_TAB,
    label: "Failures",
    command: "failures",
    about: "Where do executions stop, and why?",
    shows: [
      "When each execution failed, a line per cause, with the deploys between them",
      "Each cause with what to do about it, and a Retry rule when one would help",
      "The Lambda run behind it, and the commands that redrive its executions",
    ],
    reads: "Each failed execution's history, and the deploys around them",
  },
  {
    key: DEFINITION_TAB,
    label: "Definition",
    command: "",
    about: "What exactly does it say?",
    shows: [
      "Its Amazon States Language in colour, to fold and search",
      "Every state in a list, a click away from its lines",
      "One state's JSON to copy, or the whole of it",
    ],
    reads: "DescribeStateMachine",
  },
  {
    key: START_TAB,
    label: "Start",
    command: "",
    about: "Can I run it again, or with another input?",
    shows: [
      "An input to edit: an earlier execution's, or your own",
      "A new execution started when you click, and its steps as they run",
      "It's for real: whatever its states write or send happens",
    ],
    reads: "The inputs of its latest executions; starting one needs states:StartExecution",
  },
];

/** The ways the graph can be coloured, and what each says in its picker. */
export const COLOURINGS: { key: string; label: string; about: string }[] = [
  { key: PLAIN, label: "Plain", about: "The flow alone" },
  { key: BY_FAILURES, label: "Where executions stop", about: "Each state shaded by its share of the failures" },
  { key: BY_TIMINGS, label: "Where time goes", about: "Each state shaded by its share of the newest succeeded runs" },
  { key: BY_EXECUTION, label: "One execution", about: "The path one execution took, and how long each step took" },
];

/** What each mark means, in the order a legend lists them. */
export const MARK_WORDS: Record<StateMark, string> = {
  ok: "ran",
  failed: "failed",
  running: "never finished",
  skip: "not reached",
  h1: "some stopped here",
  h2: "many stopped here",
  h3: "most stopped here",
  t1: "under 15% of the time",
  t2: "15% of the time or more",
  t3: "half the time or more",
};

const TAB_OF_COMMAND = new Map<string, string>([
  ...MACHINE_TABS.filter((tab) => tab.command).map((tab): [string, string] => [tab.command, tab.key]),
  ["graph", OVERVIEW_TAB],
]);
const FAILED_STATUSES = new Set(["FAILED", "TIMED_OUT", "ABORTED"]);

/** The tab an address names, the Overview when it names none or one there isn't. */
export function machineTabOf(args: Record<string, string>): MachineTab {
  return MACHINE_TABS.find((tab) => tab.key === args.tab) ?? (MACHINE_TABS[0] as MachineTab);
}

/** The colouring a page opens with: where executions stop when some didn't succeed and they can be read, else plain. */
export function defaultColouring(page: MachinePage): string {
  return page.numbers?.unsuccessful && page.machine.keeps_history ? BY_FAILURES : PLAIN;
}

/** The colouring an address asks for (by=), `fallback` when it asks for none or one there isn't. */
export function colouringOf(args: Record<string, string>, fallback: string): string {
  return COLOURINGS.some((colouring) => colouring.key === args.by) ? (args.by as string) : fallback;
}

/** A state machine's page on a tab (the Overview when ''), for `days` days, with what else its address keeps. */
export function machinePage(
  name: string,
  tab = "",
  days: DayWindow = USUAL,
  options: Record<string, string> = {},
): string {
  const args: Record<string, string> = {};
  if (tab && tab !== OVERVIEW_TAB) args.tab = tab;
  Object.assign(args, dayArgs(days, DEFAULT_DAYS));
  return pageRoute(STEPFUNCTIONS, MACHINE_KIND, name, { ...args, ...options });
}

/** Where the graph's colours are read: the page's address with /marks, by what, over which days. */
export function marksAddress(name: string, by: string, days: DayWindow, execution = ""): string | null {
  if (by === PLAIN || (by === BY_EXECUTION && !execution)) return null;
  const query = new URLSearchParams({ by, ...dayQuery(days) });
  if (by === BY_EXECUTION) query.set("execution", execution);
  return `api/${STEPFUNCTIONS}/machines/${encodeURIComponent(name)}/marks?${query.toString()}`;
}

function namedMachine(action: Action): string {
  const named = action.kwargs?.name ?? action.args?.[0];
  return typeof named === "string" ? named : "";
}

/**
 * Where a call in a finding goes on the page of the state machine `names` names (its name and ARN): failures() ->
 * the Failures tab, executions() -> Executions, state_machine() and graph() -> Overview, execution() and compare() ->
 * that execution inspected, on its Compare view for the second; null for a CLI command, a
 * call about another state machine or one with no tab.
 */
export function machinePageForAction(names: string[], action: Action, days: DayWindow = USUAL): string | null {
  if (action.cli || !action.command) return null;
  if (action.command === "execution") return executionPageFor(names, action, days);
  if (action.command === "compare") {
    const other = action.kwargs?.other ?? action.args?.[1];
    return executionPageFor(names, action, days, { view: "compare", other: typeof other === "string" ? other : "" });
  }
  const tab = TAB_OF_COMMAND.get(action.command);
  const named = namedMachine(action);
  const isAboutIt = named === "" || names.includes(named);
  if (!tab || !isAboutIt) return null;
  return machinePage(names[0] ?? named, tab, days);
}

function executionPageFor(
  names: string[],
  action: Action,
  days: DayWindow,
  options: Record<string, string> = {},
): string | null {
  const ref = action.kwargs?.ref ?? action.kwargs?.execution ?? action.args?.[0];
  const machine = action.kwargs?.machine;
  if (typeof ref !== "string" || !ref) return null;
  const [named, execution] = ref.includes("/") && !ref.startsWith("arn:") ? ref.split("/", 2) : [machine, ref];
  const isAboutIt = typeof named !== "string" || named === "" || names.includes(named);
  return isAboutIt ? executionRoute(names[0] ?? "", execution ?? ref, days, options) : null;
}

/** What a link to a finding's place on the page says. */
export function machineLabelFor(action: Action): string {
  if (action.command === "execution") return "Inspect it";
  if (action.command === "compare") return "Compare them";
  const tab = MACHINE_TABS.find((each) => each.command && each.command === action.command);
  return tab ? `Open ${tab.label}` : "Open it";
}

/** The verdict's buttons: Failures first when executions fail, the executions when they run, else the definition. */
export function machineVerdictLinks(page: MachinePage): { label: string; href: string; isPrimary: boolean }[] {
  const name = page.machine.name;
  const at = (tab: string) => machinePage(name, tab, page);
  if (page.numbers?.unsuccessful) {
    return [
      { label: "See why executions fail", href: at(FAILURES_TAB), isPrimary: true },
      { label: "Latest executions", href: at("executions"), isPrimary: false },
    ];
  }
  if (page.numbers?.started) {
    return [
      { label: "Latest executions", href: at("executions"), isPrimary: page.verdict.tone !== "warn" },
      { label: "Definition", href: at(DEFINITION_TAB), isPrimary: false },
    ];
  }
  return [{ label: "Definition", href: at(DEFINITION_TAB), isPrimary: true }];
}

/** A state machine's name from its ARN ('arn:aws:states:...:stateMachine:orders' -> 'orders'); a name stays. */
export function machineName(reference: string): string {
  return reference.split(":").at(-1) ?? reference;
}

/** Where an execution opens: the state machine's Executions tab, inspecting it (on a view=, when `options` name one). */
export function executionRoute(
  machine: string,
  execution: string,
  days: DayWindow = USUAL,
  options: Record<string, string> = {},
): string {
  return machinePage(machine, "executions", days, { execution, ...options });
}

/** How an execution's status reads: 'bad' when it failed, timed out or was aborted, 'run' running, 'ok' succeeded. */
export function statusTone(status: string): string {
  if (FAILED_STATUSES.has(status)) return "bad";
  if (status === "SUCCEEDED") return "ok";
  return "run";
}

/** An execution's status in words: 'failed', 'timed out', 'running'. */
export function statusWords(status: string): string {
  return status.toLowerCase().replace(/_/g, " ");
}

/** The newest executions that didn't succeed, then the rest, for the "one execution" picker. */
export function pickableExecutions(recent: PageExecution[]): PageExecution[] {
  const failed = recent.filter((execution) => FAILED_STATUSES.has(execution.status));
  return [...failed, ...recent.filter((execution) => !FAILED_STATUSES.has(execution.status))];
}

/** A time in words: '240 ms', '2.4 s', '4m 05s', '3h 00m'. */
export function secondsWords(seconds: number | null): string {
  if (seconds === null) return "—";
  if (seconds < 1) return `${Math.round(seconds * MS_PER_SECOND)} ms`;
  if (seconds < SECONDS_PER_MINUTE) return `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)} s`;
  if (seconds < SECONDS_PER_HOUR) {
    const minutes = Math.floor(seconds / SECONDS_PER_MINUTE);
    return `${minutes}m ${String(Math.round(seconds % SECONDS_PER_MINUTE)).padStart(2, "0")}s`;
  }
  const hours = Math.floor(seconds / SECONDS_PER_HOUR);
  return `${hours}h ${String(Math.round((seconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE)).padStart(2, "0")}m`;
}

/** A share in words: '4.0%', '0.04%', '0%'. */
export function shareWords(share: number): string {
  const percent = share * PERCENT;
  if (percent === 0) return "0%";
  return percent < 0.1 ? `${percent.toFixed(2)}%` : `${percent.toFixed(1)}%`;
}

/** The marks a colouring uses, in the legend's order. */
export function usedMarks(states: Record<string, StateMark>): StateMark[] {
  const used = new Set(Object.values(states));
  return (Object.keys(MARK_WORDS) as StateMark[]).filter((mark) => used.has(mark));
}

/** A state's line on the page by name, or undefined. */
export function stateNamed(page: MachinePage, name: string): StateLine | undefined {
  return page.states.find((state) => state.name === name);
}

/** The states a state is drawn in, outermost first ('ProcessItems' for 'ResizeImage'). */
export function enclosing(page: MachinePage, name: string): string[] {
  const chain: string[] = [];
  let parent = stateNamed(page, name)?.parent ?? "";
  while (parent && !chain.includes(parent)) {
    chain.unshift(parent);
    parent = stateNamed(page, parent)?.parent ?? "";
  }
  return chain;
}

type Point = [number, number];

function distance(from: Point, to: Point): number {
  return Math.abs(from[0] - to[0]) + Math.abs(from[1] - to[1]);
}

function toward(origin: Point, to: Point, length: number): Point {
  const whole = distance(origin, to) || 1;
  return [origin[0] + ((to[0] - origin[0]) * length) / whole, origin[1] + ((to[1] - origin[1]) * length) / whole];
}

function fixed(point: Point): string {
  return `${point[0].toFixed(1)} ${point[1].toFixed(1)}`;
}

/** A line through its corners, each corner rounded (the graph's lines run only straight across or down). */
export function roundedPath(points: Point[]): string {
  if (points.length < 2) return "";
  const path = [`M${fixed(points[0] as Point)}`];
  for (let index = 1; index < points.length - 1; index += 1) {
    const before = points[index - 1] as Point;
    const corner = points[index] as Point;
    const after = points[index + 1] as Point;
    const radius = Math.min(CORNER, distance(before, corner) / 2, distance(corner, after) / 2);
    path.push(`L${fixed(toward(corner, before, radius))} Q${fixed(corner)} ${fixed(toward(corner, after, radius))}`);
  }
  path.push(`L${fixed(points.at(-1) as Point)}`);
  return path.join(" ");
}

/** The line shortened by its arrowhead, and the head: a triangle pointing the way its last stretch goes. */
export function arrowed(points: Point[]): { line: Point[]; head: string } {
  if (points.length < 2) return { line: points, head: "" };
  const [backX, backY] = points.at(-2) as Point;
  const [tipX, tipY] = points.at(-1) as Point;
  const length = distance([backX, backY], [tipX, tipY]) || 1;
  const along: Point = [(tipX - backX) / length, (tipY - backY) / length];
  const base: Point = [tipX - along[0] * (ARROW + 2), tipY - along[1] * (ARROW + 2)];
  const half: Point = [-along[1] * ARROW * ARROW_HALF, along[0] * ARROW * ARROW_HALF];
  const head = `M${fixed([tipX, tipY])} L${fixed([base[0] + half[0], base[1] + half[1]])} L${fixed([base[0] - half[0], base[1] - half[1]])} Z`;
  return { line: [...points.slice(0, -1), [base[0] + along[0], base[1] + along[1]]], head };
}

/** The zoom that fits the whole graph in a box `width` by `height`, never past 1 (life size). */
export function fitZoom(layout: FlowLayout, width: number, height: number): number {
  if (!layout.width || !layout.height || width <= 0 || height <= 0) return 1;
  const fits = Math.min((width - FIT_MARGIN) / layout.width, (height - FIT_MARGIN) / layout.height);
  return clampZoom(Math.min(1, fits));
}

/** A zoom kept from LEAST_ZOOM to MOST_ZOOM. */
export function clampZoom(zoom: number): number {
  return Math.min(MOST_ZOOM, Math.max(LEAST_ZOOM, zoom));
}

/** The box a state's ring goes round: its own, or the Map or Parallel it's drawn in when it isn't drawn. */
export function drawnBox(layout: FlowLayout, page: MachinePage, name: string): string {
  if (layout.nodes.some((node) => node.name === name)) return name;
  return enclosing(page, name).at(-1) ?? name;
}

/** The states next to one in the graph (the arrows into and out of it), and the Map or Parallel round it. */
export function neighbours(layout: FlowLayout, name: string): Set<string> {
  const near = new Set<string>([name]);
  for (const edge of layout.edges) {
    if (edge.source === name) near.add(edge.target);
    if (edge.target === name) near.add(edge.source);
  }
  const node = layout.nodes.find((each) => each.name === name);
  if (node?.parent) near.add(node.parent);
  for (const inner of node?.inner ?? []) near.add(inner);
  return near;
}

/**
 * What Nim can be asked while executions fail: why, from where they stopped, which is read only then, and how serious it
 * is. An Express state machine that keeps no logs has no record to read, so why isn't offered.
 */
export function failingAsks(page: MachinePage): NimAsk[] {
  const asks = asksOf(page.answers);
  if (!asks.length || !page.machine.keeps_history) return asks;
  const address = `api/${STEPFUNCTIONS}/why/${encodeURIComponent(page.machine.name)}?${new URLSearchParams(dayQuery(page))}`;
  return [{ question: "Why is it failing?", address, reading: "Reading where its executions stopped…" }, ...asks];
}
