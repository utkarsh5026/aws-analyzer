/**
 * What a live view says while lines arrive, none of it asking AWS: the last minutes as bars, which errors are new,
 * still coming or quiet, the answer in a sentence, and the lines themselves under a heading per minute, or few quiet ones, with the ones that say
 * the same put together. Two lines say the same when they share the shape the server gives them. Every moment is
 * measured from the server's last read, so a browser whose clock is off says the same.
 */

import type { LogsVerdict, PageLine } from "../api/logs";
import type { RunInfo } from "../api/types";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
export const SPAN_MS = 10 * MINUTE;
const SHORTEST_SPAN_MS = MINUTE;
export const BARS = 60;
/** An error not seen for this long is quiet. */
export const QUIET_MS = 3 * MINUTE;
const STILL_COMING_MS = MINUTE;
const PLATFORM = "platform";
const VARYING = /<(?:id|n|time)>/g;

/** Something a live view counts, a line or a run: when, and for an error what it says and where. */
export interface Happening {
  key: string;
  at: number;
  isError: boolean;
  shape: string;
  headline: string;
  place: string;
}

export type ProblemState = "new" | "coming" | "quiet";

/** One error over the minutes shown, however many times; `times` oldest first. */
export interface LiveProblem {
  shape: string;
  headline: string;
  places: string[];
  times: number[];
  first: number;
  last: number;
  state: ProblemState;
}

export interface PulseBar {
  count: number;
  errors: number;
}

export interface LiveBoard {
  start: number;
  end: number;
  bars: PulseBar[];
  /** The tallest bar's count, at least 1. */
  most: number;
  count: number;
  errors: number;
  problems: LiveProblem[];
}

export function lineHappenings(lines: PageLine[]): Happening[] {
  return lines.map((line) => ({
    key: line.id,
    at: Date.parse(line.time),
    isError: line.level === "error",
    shape: line.shape,
    headline: line.headline,
    place: line.label,
  }));
}

/** A run counts when it began; what made it fail when it ended. */
export function runHappenings(runs: RunInfo[]): Happening[] {
  return runs.map((run) => ({
    key: run.key,
    at: Date.parse(run.error ? run.end : run.start),
    isError: Boolean(run.error),
    shape: run.error?.shape ?? "",
    headline: run.error?.summary ?? "",
    place: "",
  }));
}

/**
 * The happenings held with the ones that came, each once, but for those too old to show at `now`: counted apart from
 * the list of lines, which drops its oldest, so a busy log's bars keep their past.
 */
export function withHappenings(held: Happening[], came: Happening[], now: number): Happening[] {
  const byKey = new Map(held.map((each) => [each.key, each]));
  for (const each of came) byKey.set(each.key, each);
  return [...byKey.values()].filter((each) => each.at >= now - SPAN_MS);
}

function stateOf(problem: LiveProblem, known: Set<string>, now: number): ProblemState {
  if (now - problem.last > QUIET_MS) return "quiet";
  return known.has(problem.shape) ? "coming" : "new";
}

const STATE_ORDER: ProblemState[] = ["new", "coming", "quiet"];

function problemsOf(errors: Happening[], known: Set<string>, now: number): LiveProblem[] {
  const byShape = new Map<string, LiveProblem>();
  for (const { at, shape, headline, place } of errors) {
    const problem = byShape.get(shape) ?? {
      shape,
      headline,
      places: [],
      times: [],
      first: at,
      last: at,
      state: "new",
    };
    problem.times.push(at);
    problem.first = Math.min(problem.first, at);
    problem.last = Math.max(problem.last, at);
    if (place && !problem.places.includes(place)) problem.places.push(place);
    byShape.set(shape, problem);
  }
  const problems = [...byShape.values()];
  for (const problem of problems) {
    problem.times.sort((left, right) => left - right);
    problem.state = stateOf(problem, known, now);
  }
  return problems.sort(
    (left, right) =>
      STATE_ORDER.indexOf(left.state) - STATE_ORDER.indexOf(right.state) ||
      right.times.length - left.times.length ||
      right.last - left.last,
  );
}

function barsOf(shown: Happening[], start: number, end: number): PulseBar[] {
  const bars: PulseBar[] = Array.from({ length: BARS }, () => ({ count: 0, errors: 0 }));
  const step = (end - start) / BARS;
  for (const each of shown) {
    const bar = bars[Math.min(BARS - 1, Math.floor((each.at - start) / step))];
    if (!bar) continue;
    bar.count += 1;
    if (each.isError) bar.errors += 1;
  }
  return bars;
}

const LANE_PLACES = 120;

/** Where a problem's dots go on its lane, in % from its start: one for however many came at the same place. */
export function laneDots(times: number[], start: number, end: number): number[] {
  const places = times.map((at) => Math.round(((at - start) / (end - start)) * LANE_PLACES));
  return [...new Set(places)].map((place) => (place / LANE_PLACES) * 100);
}

interface BoardAsked {
  happenings: Happening[];
  /** The shapes of the errors read before Live: an error of any other is new. */
  known: Set<string>;
  now: number;
  /** How far back what's held is complete: the bars never begin before it. */
  from: number;
}

/** The last SPAN_MS up to `now`, or as much of it as was read. */
export function liveBoard({ happenings, known, now, from }: BoardAsked): LiveBoard {
  const start = Math.min(Math.max(now - SPAN_MS, from), now - SHORTEST_SPAN_MS);
  const shown = happenings.filter((each) => each.at >= start && each.at <= now);
  const errors = shown.filter((each) => each.isError);
  const bars = barsOf(shown, start, now);
  return {
    start,
    end: now,
    bars,
    most: Math.max(1, ...bars.map((bar) => bar.count)),
    count: shown.length,
    errors: errors.length,
    problems: problemsOf(errors, known, now),
  };
}

/** 'just now', '40 s', '3 min': how long, without the 'ago'. */
export function lengthWords(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / SECOND));
  return seconds < 60 ? `${seconds} s` : `${Math.round(seconds / 60)} min`;
}

export function counted(count: number, noun: string): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? noun : `${noun}s`}`;
}

/** What a shape says to a reader: 'Timeout after … s'. */
export function shapeWords(shape: string): string {
  return shape.replace(VARYING, "…");
}

/** What a problem says: its own words when it came once, else what every one of them says. */
export function problemWords(problem: LiveProblem): string {
  return problem.times.length === 1 ? problem.headline : shapeWords(problem.shape);
}

export function placeWords(places: string[]): string {
  if (places.length > 1) return `${places.length} log groups`;
  return places[0] ?? "";
}

function problemDetail(problem: LiveProblem, others: number): string {
  const place = problem.places.length ? ` in ${placeWords(problem.places)}` : "";
  const more = others ? `, and ${counted(others, "other")}` : "";
  return `${problemWords(problem)} · ${problem.times.length.toLocaleString("en-US")}×${place}${more}`;
}

function newHeadline(problem: LiveProblem, now: number): string {
  const began = lengthWords(now - problem.first);
  if (problem.times.length === 1) return `A new error, ${began} ago`;
  const isComing = now - problem.last <= STILL_COMING_MS;
  return isComing
    ? `A new error began ${began} ago and is still coming`
    : `A new error came ${problem.times.length} times, the last ${lengthWords(now - problem.last)} ago`;
}

interface VerdictAsked {
  board: LiveBoard;
  /** What the view counts, one of them: 'line' or 'run'. */
  noun: string;
  /** Whether Live has read yet. */
  hasRead: boolean;
  /** Whether some lines are missing: a log group that couldn't be read, or more lines than fit. */
  isPartial: boolean;
}

function calmVerdict({ board, noun, isPartial }: VerdictAsked, quiet: LiveProblem | undefined): LogsVerdict {
  const said = `${counted(board.count, noun)} in the last ${lengthWords(board.end - board.start)}`;
  if (quiet) {
    const detail = `${problemDetail(quiet, board.problems.length - 1)}. ${said}.`;
    return { tone: "ok", headline: `No error for ${lengthWords(board.end - quiet.last)}`, detail };
  }
  if (isPartial)
    return { tone: "note", headline: `No error among the ${noun}s read`, detail: `${said}, not all read.` };
  if (!board.count) return { tone: "note", headline: `No ${noun} yet`, detail: "New ones show up here as they come." };
  return {
    tone: "ok",
    headline: "Nothing is failing",
    detail: `${said}, ${board.count === 1 ? "not an error" : "none of them an error"}.`,
  };
}

/** The answer while Live runs, in a sentence: what's new first, then what's still coming, then how long it's been calm. */
export function boardVerdict(asked: VerdictAsked): LogsVerdict {
  const { board, noun, hasRead } = asked;
  if (!hasRead && !board.count) return { tone: "note", headline: `Reading the newest ${noun}s…`, detail: "" };
  const fresh = board.problems.filter((problem) => problem.state === "new");
  const coming = board.problems.filter((problem) => problem.state === "coming");
  const [first] = fresh;
  if (first) {
    const headline = fresh.length > 1 ? `${fresh.length} new errors` : newHeadline(first, board.end);
    return { tone: "bad", headline, detail: problemDetail(first, fresh.length + coming.length - 1) };
  }
  const [old] = coming;
  if (old)
    return {
      tone: "warn",
      headline: "Nothing new, but an older error is still coming",
      detail: problemDetail(old, coming.length - 1),
    };
  const lastQuiet = [...board.problems].sort((left, right) => right.last - left.last)[0];
  return calmVerdict(asked, lastQuiet);
}

/** Lines that say the same under one heading, newest first. */
export interface Fold {
  key: string;
  lines: PageLine[];
}

/** The lines under one heading: a busy minute, or a few quiet ones together. */
export interface Stretch {
  /** The first and last minute it covers, as when each began, in ms. */
  start: number;
  end: number;
  lines: number;
  errors: number;
  folds: Fold[];
}

/** A heading with this many lines takes no later minute. */
const STRETCH_FULL = 8;
const STRETCH_MOST_MS = 10 * MINUTE;

function minuteOf(line: PageLine): number {
  return Math.floor(Date.parse(line.time) / MINUTE) * MINUTE;
}

function foldsOf(lines: PageLine[], start: number, isFolding: boolean): Fold[] {
  const folds = new Map<string, Fold>();
  for (const line of lines) {
    const key = isFolding ? `${start}|${line.group}|${line.level}|${line.shape}` : line.id;
    const fold = folds.get(key);
    if (fold) fold.lines.push(line);
    else folds.set(key, { key, lines: [line] });
  }
  return [...folds.values()];
}

/**
 * The lines (newest first) under their headings, newest first; with `isFolding`, the ones a log group wrote that say
 * the same as one. Headings are filled from the oldest line on, so a new line never moves an older one's.
 */
export function stretchesOf(lines: PageLine[], isFolding: boolean): Stretch[] {
  const filled: { start: number; end: number; lines: PageLine[] }[] = [];
  for (const line of [...lines].reverse()) {
    const minute = minuteOf(line);
    const last = filled[filled.length - 1];
    const isRoomy = last && last.lines.length < STRETCH_FULL && minute - last.start < STRETCH_MOST_MS;
    if (last && (minute === last.end || isRoomy)) {
      last.end = minute;
      last.lines.push(line);
    } else filled.push({ start: minute, end: minute, lines: [line] });
  }
  return filled.reverse().map(({ start, end, lines: held }) => ({
    start,
    end,
    lines: held.length,
    errors: held.filter((line) => line.level === "error").length,
    folds: foldsOf(held.reverse(), start, isFolding),
  }));
}

/** The first headings whose rows come to `most`, never cutting one short, and how many rows are left. */
export function firstStretches(stretches: Stretch[], most: number): { shown: Stretch[]; left: number } {
  const shown: Stretch[] = [];
  let rows = 0;
  let left = 0;
  for (const stretch of stretches) {
    if (rows < most) shown.push(stretch);
    else left += stretch.folds.length;
    rows += stretch.folds.length;
  }
  return { shown, left };
}

/** What a live list is narrowed to on the page. */
export interface LiveNarrowed {
  matches: (text: string) => boolean;
  errorsOnly: boolean;
  /** The shape of the error picked, '' for none. */
  picked: string;
  /** Whether Lambda's own START, END and REPORT lines are shown. */
  showsPlatform: boolean;
}

export function isPlatform(line: PageLine): boolean {
  return line.level === PLATFORM;
}

export function keepsLiveLine(line: PageLine, narrowed: LiveNarrowed): boolean {
  if (!narrowed.showsPlatform && isPlatform(line)) return false;
  if ((narrowed.errorsOnly || narrowed.picked) && line.level !== "error") return false;
  if (narrowed.picked && line.shape !== narrowed.picked) return false;
  return narrowed.matches(`${line.label} ${line.message}`);
}

export function keepsLiveRun(run: RunInfo, narrowed: Pick<LiveNarrowed, "matches" | "picked">): boolean {
  if (narrowed.picked && run.error?.shape !== narrowed.picked) return false;
  return narrowed.matches(`${run.request_id} ${run.lines.map((line) => `${line.text} ${line.body}`).join("\n")}`);
}

/** A function's runs as log lines, newest first, for the list that shows lines rather than runs. */
export function linesOfRuns(runs: RunInfo[], functionName: string, group: string): PageLine[] {
  const lines = runs.flatMap((run) =>
    run.lines.map((line, place) => ({
      id: `${run.key}|${place}`,
      time: line.time,
      group,
      label: functionName,
      stream: run.stream,
      level: line.report ? PLATFORM : line.level,
      headline: line.headline,
      message: line.body || line.text,
      fields: line.fields.map(({ key, value }): [string, string] => [key, value]),
      request_id: run.request_id,
      function: functionName,
      shape: line.shape,
      problem: null,
    })),
  );
  return lines.sort((left, right) => Date.parse(right.time) - Date.parse(left.time));
}
