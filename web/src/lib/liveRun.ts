/**
 * An execution's logs as they're laid out while it runs, pure: each sample of the live stream becomes sections (a
 * state of the top level each, a Parallel or Map holding what ran inside), every task a span in a lane with its log
 * lines on the execution's own clock. Anything can then be asked at any moment, so watching live and going back over
 * it are one thing: what's running at 6.2 s, the rows of the log, the squares of a Map's items, the flow ahead.
 */

import type { LiveExecution, LiveStep, PlannedState } from "../api/stepfunctions";
import type { RunInfo } from "../api/types";
import { secondsWords } from "./machinePage";

/** Lanes side by side at most for a Map: with more items at once, three are shown and the fourth is for trouble. */
export const MOST_LANES = 4;
const SAME_ROW_SECONDS = 0.14;
const HAPPENS_INSIDE = new Set(["Task", "Wait", "Fail"]);
const LAMBDA_LEVELS = new Set(["platform", "report"]);
const CAUSE_CHARS = 400;
const REQUEST_PREFIX = /\bRequestId: [\w-]+ (?:Error: )?/;

export type SpanState = "idle" | "run" | "retry" | "done" | "bad" | "stopped";

/** A line of the log: a function's own, or ("sys") what the execution did where no function writes one. */
export interface LogLine {
  key: string;
  at: number;
  level: string;
  text: string;
  fields: { key: string; value: string }[];
}

/** One task: its lane (null: not shown among a crowd of items), from when it's shown, and its lines. */
export interface Span {
  step: LiveStep;
  /** What it's called: its item's name in a Map, else its state's. */
  title: string;
  about: string;
  item: number | null;
  lane: number | null;
  shownAt: number;
  start: number;
  end: number | null;
  usual: number | null;
  memory: string;
  lines: LogLine[];
}

export interface Section {
  step: LiveStep;
  kind: "one" | "parallel" | "map";
  state: PlannedState | undefined;
  spans: Span[];
  lanes: number;
  /** More items at once than there are lanes. */
  isCrowd: boolean;
  /** How many items or branches it has. */
  total: number;
  /** How many of them ran at once at most. */
  peak: number;
}

export interface LiveRun {
  sample: LiveExecution;
  sections: Section[];
  states: Map<string, PlannedState>;
  /** When it ended, null while it runs. */
  end: number | null;
}

/** A failure's cause in words: Lambda's JSON has them in errorMessage, a crashed run's after its request ID. */
export function causeWords(cause: string): string {
  let words = cause;
  try {
    const parsed = JSON.parse(cause) as { errorMessage?: unknown } | null;
    if (typeof parsed?.errorMessage === "string") words = parsed.errorMessage;
  } catch {
    words = cause;
  }
  words = words.replace(REQUEST_PREFIX, "");
  return words.length > CAUSE_CHARS ? `${words.slice(0, CAUSE_CHARS)}…` : words;
}

function errorWords(step: LiveStep): string {
  const cause = causeWords(step.cause);
  if (!cause || cause === step.error) return step.error || "It failed.";
  return step.error ? `${step.error}: ${cause}` : cause;
}

function linesOfRun(run: RunInfo, start: number): LogLine[] {
  return run.lines
    .filter((line) => line.error || !LAMBDA_LEVELS.has(line.level))
    .map((line, place) => ({
      key: `${run.key}|${place}|${line.time}`,
      at: (Date.parse(line.time) - start) / 1000,
      level: line.error ? "error" : line.level,
      text: line.body,
      fields: line.fields,
    }));
}

function sysLine(step: LiveStep, at: number, what: string, text: string, level = "sys"): LogLine {
  return { key: `${step.id}|${what}`, at, level, text, fields: [] };
}

function triesWords(step: LiveStep, sample: LiveExecution): LogLine[] {
  const found: LogLine[] = [];
  for (const [place, attempt] of step.tries.entries()) {
    const next = step.tries[place + 1];
    const hasRun = Boolean(sample.runs[`${step.id}.${attempt.number}`]);
    if (next && attempt.end !== null) {
      const wait = secondsWords(next.offset - attempt.end);
      const why = attempt.error ? `: ${attempt.error}` : "";
      const words = `Try ${attempt.number} failed${why}. Tried again after ${wait}.`;
      found.push(sysLine(step, attempt.end, `try${attempt.number}`, words, "warn"));
    } else if (step.function && !hasRun && sample.settled && attempt.end !== null) {
      found.push(sysLine(step, attempt.end, `none${attempt.number}`, "No log lines of this run were found."));
    }
  }
  return found;
}

/** What a step that isn't Lambda's did, since the service it called writes no log here. */
function callWords(step: LiveStep, next: string): LogLine[] {
  if (step.function) return [];
  const isOver = step.end !== null && step.status === "ok";
  const took = isOver ? secondsWords((step.end ?? 0) - step.offset) : "";
  if (step.type === "Task") {
    const asked = sysLine(step, step.offset, "asked", `Called ${step.calls || "a service"}, which writes no log here.`);
    return isOver ? [asked, sysLine(step, step.end ?? 0, "answered", `It answered in ${took}.`)] : [asked];
  }
  if (step.type === "Choice") return next ? [sysLine(step, step.offset, "chose", `Went on to ${next}.`)] : [];
  if (step.type === "Wait") {
    return [sysLine(step, step.offset, "waits", isOver ? `Waited ${took}.` : "Waiting, as it's told to.")];
  }
  return [];
}

function linesOfStep(step: LiveStep, sample: LiveExecution, next: string): LogLine[] {
  const start = Date.parse(sample.execution.start ?? "");
  const runs = step.tries.flatMap((attempt) => {
    const run = sample.runs[`${step.id}.${attempt.number}`];
    return run ? linesOfRun(run, start) : [];
  });
  const failure =
    step.status === "failed" && step.end !== null ? [sysLine(step, step.end, "failed", errorWords(step), "error")] : [];
  const all = [...callWords(step, next), ...runs, ...triesWords(step, sample), ...failure];
  return all.sort((a, b) => a.at - b.at);
}

function memoryOf(step: LiveStep, sample: LiveExecution): string {
  const run = sample.runs[`${step.id}.${step.tries.length}`];
  if (!run?.max_memory_mb || !run.memory_mb) return "";
  return `${run.max_memory_mb.toLocaleString("en-US")} of ${run.memory_mb.toLocaleString("en-US")} MB`;
}

/** The step directly inside `root` that `step` runs under (itself when it's directly inside). */
function childUnder(root: LiveStep, step: LiveStep, byId: Map<number, LiveStep>): LiveStep | null {
  let at: LiveStep | undefined = step;
  while (at && at.parent !== root.id) at = byId.get(at.parent);
  return at ?? null;
}

interface Item {
  spans: Span[];
  start: number;
  end: number;
  /** When it first went wrong, Infinity when it hasn't. */
  trouble: number;
}

function itemsOf(spans: Span[]): Item[] {
  const items = new Map<number, Item>();
  for (const span of spans) {
    const key = span.item ?? 0;
    const item = items.get(key) ?? { spans: [], start: Infinity, end: 0, trouble: Infinity };
    const failed = span.step.tries.find((attempt) => attempt.outcome !== "ok" && attempt.error);
    item.spans.push(span);
    item.start = Math.min(item.start, span.start);
    item.end = Math.max(item.end, span.end ?? Infinity);
    item.trouble = Math.min(item.trouble, failed?.end ?? (span.step.status === "failed" ? (span.end ?? 0) : Infinity));
    items.set(key, item);
  }
  return [...items.values()].sort((a, b) => a.start - b.start);
}

function mostAtOnce(items: Item[]): number {
  const moments = items.flatMap((item) => [
    { at: item.start, by: 1 },
    { at: item.end, by: -1 },
  ]);
  moments.sort((a, b) => a.at - b.at || a.by - b.by);
  let now = 0;
  let most = 0;
  for (const moment of moments) {
    now += moment.by;
    most = Math.max(most, now);
  }
  return most;
}

/** Puts each of a Map's items in the first lane that's free; in a crowd, one with no lane shows once it goes wrong. */
function seatItems(spans: Span[]): { lanes: number; peak: number } {
  const items = itemsOf(spans);
  const peak = Math.max(1, mostAtOnce(items));
  const open = peak > MOST_LANES ? MOST_LANES - 1 : peak;
  const freeAt: number[] = Array.from({ length: open }, () => -1);
  for (const item of items) {
    const free = freeAt.findIndex((at) => at <= item.start);
    if (free >= 0) freeAt[free] = item.end;
    const lane = free >= 0 ? free : item.trouble < Infinity ? MOST_LANES - 1 : null;
    for (const span of item.spans) {
      span.lane = lane;
      if (free < 0) span.shownAt = Math.max(span.start, item.trouble);
    }
  }
  return { lanes: Math.min(peak, MOST_LANES), peak };
}

function spanOf(step: LiveStep, item: number | null, run: LiveRun, next = ""): Span {
  const title = item !== null ? step.label || `item ${item}` : step.name;
  return {
    step,
    title,
    about: item !== null ? (step.label ? `item ${item}` : step.name) : step.function,
    item,
    lane: 0,
    shownAt: step.offset,
    start: step.offset,
    end: step.end,
    usual: run.states.get(step.name)?.usual ?? null,
    memory: memoryOf(step, run.sample),
    lines: linesOfStep(step, run.sample, next),
  };
}

function containerSection(root: LiveStep, run: LiveRun, byId: Map<number, LiveStep>): Section {
  const isMap = root.type === "Map";
  const spans: Span[] = [];
  for (const step of run.sample.steps) {
    if (step.parent === 0 || !HAPPENS_INSIDE.has(step.type)) continue;
    const child = childUnder(root, step, byId);
    if (!child) continue;
    const span = spanOf(step, isMap ? (child.iteration ?? 0) + 1 : null, run);
    if (isMap && span.step.label === "" && child.label) span.title = child.label;
    if (!isMap) span.lane = child.branch;
    spans.push(span);
  }
  const state = run.states.get(root.name);
  const branches = Math.max(state?.inside.length ?? 0, ...spans.map((span) => (span.lane ?? 0) + 1), 1);
  const { lanes, peak } = isMap ? seatItems(spans) : { lanes: branches, peak: branches };
  const total = isMap ? (root.items ?? itemsOf(spans).length) : branches;
  const isCrowd = isMap && peak > MOST_LANES;
  return { step: root, kind: isMap ? "map" : "parallel", state, spans, lanes, isCrowd, total, peak };
}

/** A sample laid out: its sections in order, each with its tasks in lanes. */
export function liveRun(sample: LiveExecution): LiveRun {
  const { start, stop } = sample.execution;
  const end = start && stop ? (Date.parse(stop) - Date.parse(start)) / 1000 : null;
  const states = new Map(sample.states.map((state) => [state.name, state]));
  const run: LiveRun = { sample, sections: [], states, end };
  const byId = new Map(sample.steps.map((step) => [step.id, step]));
  const top = sample.steps.filter((step) => step.parent === 0);
  run.sections = top.map((step, place) => {
    if (step.type === "Map" || step.type === "Parallel") return containerSection(step, run, byId);
    const span = spanOf(step, null, run, top[place + 1]?.name ?? "");
    const state = states.get(step.name);
    return { step, kind: "one", state, spans: [span], lanes: 1, isCrowd: false, total: 1, peak: 1 };
  });
  return run;
}

/** Which of a span's tries is under way at `t` (its place, from 0). */
export function tryAt(span: Span, t: number): number {
  return Math.max(
    0,
    span.step.tries.findLastIndex((attempt) => attempt.offset <= t),
  );
}

/** When a span waiting to be tried again is, null when it isn't waiting. */
export function retryAt(span: Span, t: number): number | null {
  const place = tryAt(span, t);
  const { [place]: now, [place + 1]: next } = span.step.tries;
  return now && next && now.end !== null && t >= now.end ? next.offset : null;
}

const ENDINGS: Record<string, SpanState> = { ok: "done", failed: "bad", stopped: "stopped" };

/** How a step stands at `t`, by how it ended once it has. */
export function stepState(step: LiveStep, t: number): SpanState {
  if (t < step.offset) return "idle";
  if (step.end !== null && t >= step.end) return ENDINGS[step.status] ?? "done";
  return "run";
}

export function spanState(span: Span, t: number): SpanState {
  const state = stepState(span.step, t);
  return state === "run" && (tryAt(span, t) > 0 || retryAt(span, t) !== null) ? "retry" : state;
}

/** How each of a Map's items stands at `t`, by its number (a place never started is 'idle'). */
export function itemStates(section: Section, t: number, states: Map<string, PlannedState>): SpanState[] {
  const found: SpanState[] = Array.from({ length: section.total }, () => "idle");
  const latest = new Map<number, Span>();
  for (const span of section.spans) {
    if (span.item === null || span.start > t) continue;
    const before = latest.get(span.item);
    if (!before || span.start >= before.start) latest.set(span.item, span);
  }
  for (const [item, span] of latest) {
    const state = spanState(span, t);
    const hasMore = state === "done" && Boolean(states.get(span.step.name)?.next);
    found[item - 1] = hasMore ? "run" : state;
  }
  return found;
}

/** What the reader looks for: words in any line or its step's name, and only errors and warnings when asked. */
export interface Sift {
  words: string;
  onlyProblems: boolean;
}

export function isSifting(sift: Sift): boolean {
  return Boolean(sift.words) || sift.onlyProblems;
}

export function isTrouble(line: LogLine): boolean {
  return line.level === "error" || line.level === "warn";
}

export function keepsLine(span: Span, line: LogLine, sift: Sift): boolean {
  if (sift.onlyProblems && !isTrouble(line)) return false;
  if (!sift.words) return true;
  const fields = line.fields.map((field) => `${field.key}=${field.value}`).join(" ");
  const text = `${span.title} ${span.step.name} ${span.step.function} ${line.text} ${fields}`;
  return text.toLowerCase().includes(sift.words.toLowerCase());
}

/** What sits in a lane at a moment: a line, the name of the task the lane goes on to, or how one ended. */
export interface Cell {
  key: string;
  at: number;
  lane: number;
  kind: "name" | "line" | "ending";
  span: Span;
  line?: LogLine;
}

export interface Row {
  key: string;
  at: number;
  cells: Cell[];
}

const ORDER = { name: 0, line: 1, ending: 2 };

function cellsOf(section: Section, sift: Sift): Cell[] {
  const cells: Cell[] = [];
  const isWhole = !isSifting(sift);
  for (const span of section.spans) {
    if (span.lane === null) continue;
    const { lane } = span;
    const id = span.step.id;
    if (isWhole) cells.push({ key: `${id}|name`, at: span.shownAt, lane, kind: "name", span });
    for (const line of span.lines) {
      if (!keepsLine(span, line, sift)) continue;
      cells.push({ key: line.key, at: Math.max(line.at, span.start), lane, kind: "line", span, line });
    }
    const hasEnding = span.step.type === "Task" && span.end !== null;
    if (isWhole && hasEnding) cells.push({ key: `${id}|end`, at: span.end ?? 0, lane, kind: "ending", span });
  }
  return cells.sort((a, b) => a.at - b.at || ORDER[a.kind] - ORDER[b.kind]);
}

/** A lane says which task it's on whenever that changes; one with a single task says it in its head alone. */
function named(cells: Cell[], section: Section): Cell[] {
  const perLane = new Map<number, Set<number>>();
  for (const span of section.spans) {
    if (span.lane !== null) perLane.set(span.lane, (perLane.get(span.lane) ?? new Set()).add(span.step.id));
  }
  const on = new Map<number, number>();
  const found: Cell[] = [];
  for (const cell of cells) {
    const isAlone = section.kind !== "map" && (perLane.get(cell.lane)?.size ?? 0) < 2;
    const id = cell.span.step.id;
    if (cell.kind === "name" && isAlone) continue;
    if (cell.kind !== "name" && !isAlone && on.get(cell.lane) !== id) {
      found.push({ ...cell, key: `${cell.key}|again`, kind: "name" });
    }
    on.set(cell.lane, id);
    found.push(cell);
  }
  return found;
}

/** A section's log as rows: a row is one moment across its lanes, and each lane has at most one thing in it. */
export function rowsOf(section: Section, sift: Sift): Row[] {
  const rows: Row[] = [];
  for (const cell of named(cellsOf(section, sift), section)) {
    const last = rows.at(-1);
    const isTaken = last?.cells.some((each) => each.lane === cell.lane);
    if (!last || isTaken || cell.at - last.at > SAME_ROW_SECONDS)
      rows.push({ key: cell.key, at: cell.at, cells: [cell] });
    else last.cells.push(cell);
  }
  return rows;
}

/** One line of the whole log in time order: a task's line or ending with the lanes open beside it, or a section's
 *  start or end ('mark'). */
export interface StreamRow {
  key: string;
  at: number;
  section: Section;
  mark: "" | "start" | "end";
  cell: Cell | null;
  showsName: boolean;
  /** The lanes with a task going at this moment. */
  open: number[];
}

function openLanes(section: Section, at: number): number[] {
  const lanes = section.spans
    .filter((span) => span.lane !== null && span.shownAt <= at && (span.end === null || span.end >= at))
    .map((span) => span.lane as number);
  return [...new Set(lanes)].sort((a, b) => a - b);
}

export function streamOf(sections: Section[], sift: Sift): StreamRow[] {
  const isWhole = !isSifting(sift);
  const rows: StreamRow[] = [];
  let last: number | null = null;
  for (const section of sections) {
    const isFork = section.kind !== "one";
    const mark = (at: number, which: "start" | "end"): StreamRow => ({
      key: `${section.step.id}|${which}`,
      at,
      section,
      mark: which,
      cell: null,
      showsName: false,
      open: [],
    });
    if (isWhole && isFork) rows.push(mark(section.step.offset, "start"));
    last = null;
    for (const cell of cellsOf(section, sift)) {
      if (cell.kind === "name") continue;
      const id = cell.span.step.id;
      const open = isFork ? openLanes(section, cell.at) : [0];
      rows.push({ key: cell.key, at: cell.at, section, mark: "", cell, showsName: last !== id, open });
      last = id;
    }
    if (isWhole && isFork && section.step.end !== null) rows.push(mark(section.step.end, "end"));
  }
  return rows;
}

/** How many of a list ordered by time have happened by `t`. */
export function countBy(rows: { at: number }[], t: number): number {
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((rows[middle]?.at ?? Infinity) <= t) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** When each error and warning of the shown lanes was logged, oldest first. */
export function troubles(run: LiveRun): { at: number }[] {
  const found = run.sections.flatMap((section) =>
    section.spans.filter((span) => span.lane !== null).flatMap((span) => span.lines.filter(isTrouble)),
  );
  return found.map((line) => ({ at: line.at })).sort((a, b) => a.at - b.at);
}

/** The task that broke the execution: the last to fail in the last section that did. */
export function brokenSpan(run: LiveRun): Span | undefined {
  const section = run.sections.findLast((each) => each.step.status === "failed" || each.step.type === "Fail");
  return section?.spans.findLast((span) => span.step.status === "failed" && span.lane !== null);
}

/** A column of the flow: a state, a Parallel's branches (each its states in order), a Map, or 'not known yet'. */
export interface FlowColumn {
  key: string;
  kind: "one" | "parallel" | "map" | "unknown";
  name: string;
  branches: string[][];
}

const CHAIN_MOST = 60;

function chainFrom(first: string, states: Map<string, PlannedState>): string[] {
  const names: string[] = [];
  let at = first;
  while (at && !names.includes(at) && names.length < CHAIN_MOST) {
    names.push(at);
    at = states.get(at)?.next ?? "";
  }
  return names;
}

function columnOf(name: string, states: Map<string, PlannedState>): FlowColumn {
  const state = states.get(name);
  if (state?.type === "Parallel") {
    return { key: name, kind: "parallel", name, branches: state.inside.map((first) => chainFrom(first, states)) };
  }
  return { key: name, kind: state?.type === "Map" ? "map" : "one", name, branches: [] };
}

/** The flow as columns, left to right: the states it went through in the order it first did, then the ones ahead as
 *  far as the definition says without a choice. */
export function flowColumns(run: LiveRun): FlowColumn[] {
  const taken = [...new Set(run.sections.map((section) => section.step.name))];
  const last = run.sections.at(-1)?.step;
  const hasSucceeded = run.end !== null && run.sample.execution.status === "SUCCEEDED";
  const from = last ? (run.states.get(last.name)?.next ?? "") : run.sample.start_at;
  const ahead = hasSucceeded ? [] : chainFrom(from, run.states).filter((name) => !taken.includes(name));
  const columns = [...taken, ...ahead].map((name) => columnOf(name, run.states));
  const stopsAt = run.states.get(ahead.at(-1) ?? last?.name ?? "");
  const isUndecided = run.end === null && stopsAt?.type === "Choice";
  return isUndecided ? [...columns, { key: "?", kind: "unknown", name: "", branches: [] }] : columns;
}

/** The latest run of a state begun by `t`, and how many there were. */
export function stateRun(run: LiveRun, name: string, t: number): { step: LiveStep | undefined; times: number } {
  const begun = run.sample.steps.filter((step) => step.name === name && step.offset <= t);
  return { step: begun.at(-1), times: begun.length };
}

/** The span of a step, for opening it from the flow. */
export function spanOfStep(run: LiveRun, id: number): Span | undefined {
  for (const section of run.sections) {
    const span = section.spans.find((each) => each.step.id === id);
    if (span) return span;
  }
  return undefined;
}
