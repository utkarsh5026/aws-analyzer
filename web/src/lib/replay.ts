/**
 * One Step Functions execution played over its state machine's graph (ui/stepfunctions/Replay.tsx): a token per state
 * it was in, travelling the arrow it took, sitting on the state while it ran (longer on a slow one), stumbling when a
 * try failed, and cheering at End or falling over where the execution stopped. Pure: the page asks where everything is
 * at a moment (`tokensAt`, `marksAt`, `captionAt`), so it can be paused and dragged back and forth.
 */

import type { ExecutionView, FlowLayout, FlowNode, PageMarks, StateMark, StepDetail } from "../api/stepfunctions";
import { secondsWords } from "./machinePage";
import { along, eased, momentAt, type Point, realAt, type Timeline, timelineOf } from "./playback";

const START = "(start)";
const END = "(end)";
const FINISH_MS = 1100;
const FADE_MS = 260;
const STUMBLE_MS = 320;
const MOST_STEPS = 120;
const MOST_SLOTS = 6;
const SLOT_GAP = 17;
const INNER_PERCH = 0.66;
const CAUGHT_UP = 0.001;

/** What a token is doing: travelling, working, waiting to try again, asleep in a Wait, stumbling, fallen or cheering. */
export type Mood = "go" | "work" | "wait" | "sleep" | "stumble" | "fallen" | "cheer";

interface Try {
  start: number;
  end: number;
  isFailed: boolean;
  error: string;
}

/** One stay in a state, in the replay's own milliseconds. */
export interface Visit {
  name: string;
  type: string;
  from: number;
  enter: number;
  leave: number;
  /** When its token is gone: carried on to the next state, or faded. */
  gone: number;
  path: Point[];
  /** Its place beside others in the same state at once (a Map's iterations); -1 when there's no room to draw it. */
  slot: number;
  outcome: "ok" | "failed" | "running";
  /** Whether it was still running when the execution was stopped. */
  isCutOff: boolean;
  error: string;
  tries: Try[];
  /** The state it came from, '' when it came along no arrow. */
  source: string;
}

export interface Replay {
  timeline: Timeline;
  length: number;
  visits: Visit[];
  /** When something changes colour or words, in order. */
  beats: number[];
  /** Steps past what's replayed. */
  leftOut: number;
}

export interface Token {
  key: number;
  x: number;
  y: number;
  mood: Mood;
}

interface Stay {
  step: StepDetail;
  start: number;
  end: number;
}

/** Where a token stands on a state: the middle of its top, further right inside a box so the box's name shows. */
function perchOf(node: FlowNode | undefined): Point {
  if (!node) return [0, 0];
  return [node.x + node.width * (node.parent ? INNER_PERCH : 0.5), node.y];
}

function outcomeOf(step: StepDetail, execution: string): Visit["outcome"] {
  if (step.status === "running") return execution === "RUNNING" ? "running" : "failed";
  return step.status === "failed" || step.type === "Fail" ? "failed" : "ok";
}

function staysOf(view: ExecutionView, total: number): Stay[] {
  return view.steps.slice(0, MOST_STEPS).map((step) => ({
    step,
    start: step.offset,
    end: step.seconds === null ? Math.max(total, step.offset) : step.offset + step.seconds,
  }));
}

function triesOf(stay: Stay): { start: number; end: number }[] {
  return stay.step.attempts.map((attempt) => ({
    start: Math.max(stay.start, attempt.offset),
    end: Math.min(stay.end, attempt.offset + (attempt.seconds ?? stay.end - attempt.offset)),
  }));
}

function timesOf(stays: Stay[], total: number): number[] {
  const times = [0, total];
  for (const stay of stays) {
    times.push(stay.start, stay.end);
    for (const attempt of triesOf(stay)) times.push(attempt.start, attempt.end);
  }
  return times;
}

function visitOf(stay: Stay, timeline: Timeline, execution: string): Visit {
  const { step } = stay;
  const arrival = momentAt(timeline, stay.start);
  const leave = Math.max(arrival.leaves, momentAt(timeline, stay.end).arrives);
  const tries = triesOf(stay).map((attempt, index) => ({
    start: Math.max(arrival.leaves, momentAt(timeline, attempt.start).leaves),
    end: momentAt(timeline, attempt.end).arrives,
    isFailed: ["failed", "timed out"].includes(step.attempts[index]?.outcome ?? ""),
    error: step.attempts[index]?.error ?? "",
  }));
  return {
    name: step.name,
    type: step.type,
    from: arrival.arrives,
    enter: arrival.leaves,
    leave,
    gone: Number.POSITIVE_INFINITY,
    path: [],
    slot: 0,
    outcome: outcomeOf(step, execution),
    isCutOff: step.status === "running" && execution !== "RUNNING",
    error: step.error,
    tries,
    source: "",
  };
}

/** Finds each state's way in: along the arrow from the state before it, from Start, or down from the box round it. */
function linkVisits(visits: Visit[], layout: FlowLayout): void {
  const nodes = new Map([...layout.nodes, ...layout.pills].map((node) => [node.name, node]));
  const carriedOn = new Set<Visit>();
  for (const [index, visit] of visits.entries()) {
    const perch = perchOf(nodes.get(visit.name));
    const into = layout.edges.filter((edge) => edge.target === visit.name);
    const before = visits
      .slice(0, index)
      .findLast(
        (each) =>
          !carriedOn.has(each) &&
          each.leave <= visit.from + CAUGHT_UP &&
          into.some((edge) => edge.source === each.name),
      );
    const edge = into.find((each) => each.source === (before?.name ?? START));
    if (edge) {
      const setsOff = before ? before.path.at(-1) : undefined;
      visit.path = setsOff ? [setsOff, ...edge.points] : [...edge.points];
      visit.source = edge.source;
    } else {
      const parent = nodes.get(nodes.get(visit.name)?.parent ?? "");
      visit.path = parent ? [perchOf(parent), perch] : [perch];
    }
    if (before) {
      carriedOn.add(before);
      before.gone = visit.from;
    }
  }
}

/** A Map's or Parallel's token goes with the box round it: one that's done fades, one that fell stays until that moves on. */
function settleInner(visits: Visit[], layout: FlowLayout): void {
  const parents = new Map(layout.nodes.map((node) => [node.name, node.parent]));
  for (const visit of visits) {
    const parent = parents.get(visit.name);
    if (!parent || Number.isFinite(visit.gone)) continue;
    const box = visits.findLast((each) => each.name === parent && each.enter <= visit.enter);
    visit.gone = visit.outcome === "ok" ? visit.leave + FADE_MS : (box?.gone ?? Number.POSITIVE_INFINITY);
  }
}

function giveSlots(visits: Visit[]): void {
  for (const [index, visit] of visits.entries()) {
    const beside = visits.slice(0, index).filter((each) => each.name === visit.name && each.gone > visit.from);
    const taken = new Set(beside.map((each) => each.slot));
    const free = Array.from({ length: MOST_SLOTS }, (_, slot) => slot).find((slot) => !taken.has(slot));
    visit.slot = free ?? -1;
  }
}

function toTheEnd(visits: Visit[], layout: FlowLayout, length: number): Visit | null {
  const last = visits.findLast((visit) =>
    layout.edges.some((edge) => edge.source === visit.name && edge.target === END),
  );
  const edge = layout.edges.find((each) => each.source === last?.name && each.target === END);
  if (!last || !edge || last.outcome !== "ok") return null;
  const enter = length + (visits[0] ? visits[0].enter - visits[0].from : 0);
  last.gone = length;
  const setsOff = last.path.at(-1);
  return {
    ...last,
    name: END,
    type: "End",
    from: length,
    enter,
    leave: enter,
    gone: Number.POSITIVE_INFINITY,
    path: setsOff ? [setsOff, ...edge.points] : [...edge.points],
    slot: 0,
    tries: [],
    source: last.name,
  };
}

/** The replay of an execution over its state machine's graph, or null when no step of it was read. */
export function replayOf(view: ExecutionView, layout: FlowLayout): Replay | null {
  const total = view.marks.seconds;
  const stays = staysOf(view, total);
  if (!stays.length) return null;
  const timeline = timelineOf(timesOf(stays, total), new Set(stays.map((stay) => stay.start)), total);
  const visits = stays.map((stay) => visitOf(stay, timeline, view.execution.status));
  linkVisits(visits, layout);
  settleInner(visits, layout);
  giveSlots(visits);
  const leftOut = view.steps.length - stays.length + view.steps_left_out;
  const hasSucceeded = view.execution.status === "SUCCEEDED" && !leftOut;
  const end = hasSucceeded ? toTheEnd(visits, layout, timeline.length) : null;
  if (end) visits.push(end);
  const moments = visits.flatMap((visit) => [
    visit.from,
    visit.enter,
    visit.leave,
    ...visit.tries.flatMap((each) => [each.start, each.end]),
  ]);
  const beats = [...new Set(moments)].sort((a, b) => a - b);
  return { timeline, visits, beats, leftOut, length: (end?.enter ?? timeline.length) + FINISH_MS };
}

/** How many beats have passed: what the page redraws the graph on, rather than on every frame. */
export function beatAt(replay: Replay, at: number): number {
  const next = replay.beats.findIndex((beat) => beat > at);
  return next === -1 ? replay.beats.length : next;
}

function tryAt(visit: Visit, at: number): { number: number; isWaiting: boolean; last: Try | undefined } {
  const started = visit.tries.filter((each) => each.start <= at);
  const last = started.at(-1);
  return { number: started.length, isWaiting: Boolean(last?.isFailed && at >= last.end), last };
}

function moodAt(visit: Visit, at: number): Mood {
  if (at < visit.enter) return "go";
  if (visit.type === "End") return "cheer";
  if (at >= visit.leave && visit.outcome === "failed") return "fallen";
  if (visit.type === "Wait") return "sleep";
  const { isWaiting, last } = tryAt(visit, at);
  if (isWaiting && last) return at < last.end + STUMBLE_MS ? "stumble" : "wait";
  return "work";
}

/** Every token on the graph at a moment. `glides` false puts a travelling one where it set off (reduced motion). */
export function tokensAt(replay: Replay, at: number, glides = true): Token[] {
  const tokens: Token[] = [];
  for (const [key, visit] of replay.visits.entries()) {
    if (visit.slot < 0 || at < visit.from || at >= visit.gone) continue;
    const travelled = eased((at - visit.from) / (visit.enter - visit.from || 1));
    const [x, y] = along(visit.path, glides ? travelled : at < visit.enter ? 0 : 1);
    tokens.push({ key, x: x + visit.slot * SLOT_GAP * travelled, y, mood: moodAt(visit, at) });
  }
  return tokens;
}

function markAt(visits: Visit[], at: number, final: StateMark | undefined): StateMark {
  const entered = visits.filter((visit) => visit.enter <= at);
  if (!entered.length) return "skip";
  const isIn = entered.some((visit) => at < visit.leave || visit.outcome === "running");
  if (isIn) return "running";
  if (entered.length === visits.length && final) return final;
  return entered.at(-1)?.outcome === "failed" ? "failed" : "ok";
}

function noteAt(visits: Visit[], at: number): string {
  const now = visits.findLast((visit) => visit.enter <= at && at < visit.leave);
  if (!now || now.tries.length < 2) return "";
  const { number, isWaiting } = tryAt(now, at);
  return isWaiting ? `waiting for try ${number + 1}` : `try ${Math.max(1, number)}`;
}

/** The graph's colours at a moment: states not reached yet faint, the ones it's in lit, the rest as they ended. */
export function marksAt(replay: Replay, final: PageMarks, at: number): PageMarks {
  const states: Record<string, StateMark> = {};
  const notes: Record<string, string> = {};
  const byName = new Map<string, Visit[]>();
  for (const visit of replay.visits) byName.set(visit.name, [...(byName.get(visit.name) ?? []), visit]);
  for (const name of new Set([...Object.keys(final.states), ...byName.keys()])) {
    const visits = byName.get(name) ?? [];
    states[name] = markAt(visits, at, final.states[name]);
    const isDone = visits.length > 0 && visits.every((visit) => visit.leave <= at);
    const note = isDone ? (final.notes[name] ?? "") : noteAt(visits, at);
    if (note) notes[name] = note;
  }
  const taken = replay.visits
    .filter((visit) => visit.source && visit.from <= at)
    .map((visit): [string, string] => [visit.source, visit.name]);
  return { ...final, states, notes, taken };
}

function staying(visit: Visit, at: number): string {
  if (visit.type === "Fail") return `It ends without succeeding, at ${visit.name}`;
  if (at >= visit.leave && visit.isCutOff) return `${visit.name} was still running when the execution was stopped`;
  if (at >= visit.leave && visit.outcome === "failed") {
    return `${visit.name} failed${visit.error ? `: ${visit.error}` : ""}`;
  }
  if (visit.type === "Wait") return `${visit.name} is waiting`;
  if (visit.type === "Choice") return `${visit.name} picks a way`;
  const { number, isWaiting, last } = tryAt(visit, at);
  if (isWaiting && last) {
    return `${visit.name}: try ${number} failed${last.error ? ` (${last.error})` : ""}, waiting to try again`;
  }
  return number > 1 ? `${visit.name} is running, try ${number}` : `${visit.name} is running`;
}

/** What's happening at a moment, in one line: the state entered last, and how many others are running beside it. */
export function captionAt(replay: Replay, at: number): string {
  const here = replay.visits.filter((visit) => visit.from <= at && at < visit.gone);
  const latest = here.at(-1);
  if (!latest) return "";
  if (latest.type === "End") return `Done in ${secondsWords(replayedSeconds(replay, at))}`;
  if (at < latest.enter) return `On to ${latest.name}`;
  const beside = here.filter((visit) => visit.name === latest.name && at < visit.leave).length;
  return `${staying(latest, at)}${beside > 1 ? `, ${beside} of them at once` : ""}`;
}

/** The real seconds the execution had been going at a moment of its replay. */
export function replayedSeconds(replay: Replay, at: number): number {
  return realAt(replay.timeline, at);
}
