/**
 * The Invoke tab's calls side by side, pure: what a look at the server's board changes, the sentence that says how they
 * stand, their bars on one clock, and their log lines as one stream.
 */

import type { CallsLook, InvokeCall } from "../api/invoke";
import type { RunInfo, RunLine } from "../api/types";

const MS_PER_SECOND = 1000;
/** Calls this long after the ones before them start a clock of their own. */
const NEW_CLOCK_AFTER_MS = 60_000;
const CLOCK_SHORTEST_S = 5;
const TICK_STEPS_S = [1, 2, 5, 10, 30, 60, 120, 300];
const TICKS_MOST = 5;
const LINES_MOST = 2000;

export interface Calls {
  board: string;
  version: number;
  atOnce: number;
  /** The server still follows their log, so there's more to come. */
  isWatched: boolean;
  /** What to add to this browser's clock to get the server's, in ms. */
  skew: number;
  /** Oldest first. */
  list: InvokeCall[];
}

export const NO_CALLS: Calls = { board: "", version: 0, atOnce: 0, isWatched: false, skew: 0, list: [] };

/** The calls after a look at the board: the changed ones replaced, the new ones added, the forgotten ones dropped. */
export function afterLook(calls: Calls, look: CallsLook, clock: number): Calls {
  const isSameBoard = calls.board === look.board;
  if (isSameBoard && look.version < calls.version) return calls;
  const byNumber = new Map(isSameBoard ? calls.list.map((call) => [call.number, call]) : []);
  for (const call of look.calls) byNumber.set(call.number, call);
  const list = look.numbers.flatMap((number) => byNumber.get(number) ?? []);
  return {
    board: look.board,
    version: look.version,
    atOnce: look.at_once,
    isWatched: look.is_watched,
    skew: Date.parse(look.now) - clock,
    list,
  };
}

export function isUnanswered(call: InvokeCall): boolean {
  return call.state === "waiting" || call.state === "running";
}

export type CallTone = "" | "ok" | "warn" | "bad";

/** How a call ended, as a tone: '' while it hasn't. */
export function callTone(call: InvokeCall): CallTone {
  if (call.state === "failed") return "bad";
  if (!call.page) return "";
  return call.page.ok ? "ok" : "bad";
}

/** What went wrong with a call, in a few words; '' when nothing did. */
export function callProblem(call: InvokeCall): string {
  if (callTone(call) !== "bad") return "";
  return call.page?.verdict.headline ?? "couldn't be made";
}

/** How long a call has taken, in ms, from sending it to its answer or to `now`; null before it's sent. */
export function tookMs(call: InvokeCall, now: number): number | null {
  if (!call.sent_at) return null;
  const end = call.ended_at ? Date.parse(call.ended_at) : now;
  return Math.max(0, end - Date.parse(call.sent_at));
}

export function secondsWords(ms: number): string {
  return `${(ms / MS_PER_SECOND).toFixed(1)} s`;
}

export interface Standing {
  headline: string;
  /** The newest failure, said in red: its input and what went wrong. */
  failure: string;
  /** What's still going. */
  rest: string;
}

function counted(count: number, word: string): string {
  return count ? `${count} ${word}` : "";
}

function joined(parts: string[]): string {
  return parts.filter(Boolean).join(", ");
}

function overHeadline(over: InvokeCall[], failed: number): string {
  const total = `${over.length} ${over.length === 1 ? "call" : "calls"}`;
  if (!over.length) return "Nothing was sent";
  if (!failed) return over.length === 1 ? "It worked" : `All ${total} worked`;
  if (failed === over.length) return over.length === 1 ? "It failed" : `All ${total} failed`;
  return `${failed} of ${total} failed`;
}

/** How the calls stand, in a sentence: how many run, wait and answered, the newest failure, the longest one going. */
export function standing(calls: InvokeCall[], now: number, timeoutS: number): Standing {
  const running = calls.filter((call) => call.state === "running");
  const waiting = calls.filter((call) => call.state === "waiting");
  const over = calls.filter((call) => call.state === "answered" || call.state === "failed");
  const failed = over.filter((call) => callTone(call) === "bad");
  const newest = failed.at(-1);
  const failure = newest ? `${newest.label}: ${callProblem(newest)}` : "";
  if (!running.length && !waiting.length) {
    return { headline: overHeadline(over, failed.length), failure, rest: "" };
  }

  const headline = joined([
    counted(running.length, "running"),
    counted(waiting.length, "waiting"),
    counted(over.length, "answered"),
  ]);
  const longest = running.reduce<InvokeCall | null>(
    (most, call) => (most && (tookMs(most, now) ?? 0) >= (tookMs(call, now) ?? 0) ? most : call),
    null,
  );
  const seconds = longest ? Math.round((tookMs(longest, now) ?? 0) / MS_PER_SECOND) : 0;
  const rest = longest ? `Longest running: ${longest.label}, ${seconds} s of its ${timeoutS} s timeout` : "";
  return { headline, failure, rest };
}

/** The clock the newest calls share: when it starts and how long it is, in ms, and its ticks in seconds. */
export interface Clock {
  start: number;
  length: number;
  ticks: number[];
}

/**
 * The clock for the newest calls: back from the last one to the first gap of over a minute with nothing running, so
 * calls made ten minutes apart don't squeeze each other's bars to nothing. Null before anything is sent.
 */
export function clockOf(calls: InvokeCall[], now: number): Clock | null {
  const sent = calls.filter((call) => call.sent_at).sort((a, b) => sentAt(a) - sentAt(b));
  if (!sent.length) return null;
  let start = sentAt(sent[0] as InvokeCall);
  let end = start;
  for (const call of sent) {
    if (sentAt(call) - end > NEW_CLOCK_AFTER_MS) start = sentAt(call);
    end = Math.max(end, sentAt(call) + (tookMs(call, now) ?? 0));
  }
  const seconds = Math.max(CLOCK_SHORTEST_S, ((end - start) / MS_PER_SECOND) * 1.08);
  const step = TICK_STEPS_S.find((each) => seconds / each <= TICKS_MOST) ?? Math.ceil(seconds / TICKS_MOST);
  const ticks = Array.from({ length: Math.floor(seconds / step) + 1 }, (_, index) => index * step);
  return { start, length: seconds * MS_PER_SECOND, ticks };
}

function sentAt(call: InvokeCall): number {
  return Date.parse(call.sent_at ?? call.asked_at);
}

/** A call's bar on the clock, as shares of it: where it starts, its cold start and the rest. */
export interface Bar {
  left: number;
  cold: number;
  rest: number;
}

/** Null for a call that wasn't sent, or was sent before this clock starts. */
export function barOf(call: InvokeCall, clock: Clock, now: number): Bar | null {
  const took = tookMs(call, now);
  if (took === null || sentAt(call) < clock.start) return null;
  const cold = Math.min(took, call.page?.init_ms ?? call.run?.init_ms ?? 0);
  return {
    left: (sentAt(call) - clock.start) / clock.length,
    cold: cold / clock.length,
    rest: (took - cold) / clock.length,
  };
}

/** The run a call's lines are from: its own once it answered, till then the one that's most likely its. */
export function runOf(call: InvokeCall): RunInfo | null {
  return call.page?.run ?? call.run;
}

/** Whether a call's lines are a guess: it runs beside others, and Lambda hasn't said which run is its. */
export function isGuess(call: InvokeCall, calls: InvokeCall[]): boolean {
  if (call.state !== "running" || !call.run) return false;
  return calls.filter((each) => each.state === "running" && !each.dry_run).length > 1;
}

export interface StreamLine {
  key: string;
  call: InvokeCall;
  line: RunLine;
}

/** Every call's lines in the order they were written, the newest LINES_MOST of them. */
export function oneStream(calls: InvokeCall[]): StreamLine[] {
  const lines = calls.flatMap((call) =>
    (runOf(call)?.lines ?? []).map((line, index) => ({ key: `${call.number}|${index}`, call, line })),
  );
  return lines.sort((a, b) => Date.parse(a.line.time) - Date.parse(b.line.time)).slice(-LINES_MOST);
}

/** The call to show: the one picked, the only one there is, or null for all of them together. */
export function shownCall(calls: InvokeCall[], picked: number | null): InvokeCall | null {
  if (picked === null) return calls.length === 1 ? (calls[0] ?? null) : null;
  return calls.find((call) => call.number === picked) ?? null;
}

/** Runs `send` for a click, but not for the second one of a double click: each call runs the function for real. */
export function onceAClick(send: () => void): (event: Pick<MouseEvent, "detail">) => void {
  return (event) => {
    if (event.detail <= 1) send();
  };
}
