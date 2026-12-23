/**
 * What an execution is doing at a moment, in a sentence made from its states' own names, pure: the headline over the
 * live logs, what a fork came to once its branches or items are done, a task's clock, and how its ending reads.
 */

import type { LiveExecution } from "../api/stepfunctions";
import {
  causeWords,
  itemStates,
  type LiveRun,
  retryAt,
  type Section,
  type Span,
  type SpanState,
  spanState,
  tryAt,
} from "./liveRun";
import { secondsWords } from "./machinePage";

const LATE_BY = 1.3;
const LATE_SECONDS = 1;
const QUOTE_CHARS = 90;

export interface Now {
  tone: string;
  headline: string;
  detail: string;
}

/** 'a', 'a and b', 'a, b and c'. */
export function listed(names: string[]): string {
  if (names.length < 2) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** Whether `took` seconds is well past what's usual. */
export function isLate(took: number, usual: number | null): boolean {
  return usual !== null && took > usual * LATE_BY && took - usual > LATE_SECONDS;
}

function usuallyWords(usual: number | null): string {
  return usual === null ? "" : `Usually takes ${secondsWords(usual)}.`;
}

function lastWords(span: Span, t: number): string {
  const said = span.lines.filter((line) => line.at <= t && line.level !== "sys");
  const line = said.findLast((each) => each.level === "warn" || each.level === "error") ?? said.at(-1);
  if (!line) return "";
  const text = line.text.split("\n")[0] ?? "";
  return ` Its log says "${text.length > QUOTE_CHARS ? `${text.slice(0, QUOTE_CHARS)}…` : text}".`;
}

function lateWords(span: Span, t: number): string {
  const took = secondsWords(t - span.start);
  return `It has taken ${took}, and usually takes ${secondsWords(span.usual)}.${lastWords(span, t)}`;
}

function sayOne(section: Section, t: number): Now {
  const span = section.spans[0];
  const { name, type } = section.step;
  if (span && span.step.type === "Task") {
    const retry = retryAt(span, t);
    if (retry !== null || tryAt(span, t) > 0) {
      const which = tryAt(span, t) + (retry !== null ? 2 : 1);
      return {
        tone: "warn",
        headline: `Running ${name}, try ${which}`,
        detail: `It failed before.${lastWords(span, t)}`,
      };
    }
    if (isLate(t - span.start, span.usual)) {
      return { tone: "warn", headline: `Running ${name}, longer than usual`, detail: lateWords(span, t) };
    }
  }
  const headline = type === "Wait" ? `Waiting in ${name}` : `Running ${name}`;
  return { tone: "", headline, detail: usuallyWords(span?.usual ?? null) };
}

function sayParallel(section: Section, t: number): Now {
  const going = section.spans.filter((span) => span.start <= t && (span.end === null || t < span.end));
  const names = [...new Set(going.map((span) => span.step.name))];
  const count = section.total;
  if (!going.length)
    return { tone: "", headline: `Running ${section.step.name}`, detail: `${count} branches at once.` };
  const headline =
    going.length === 1 && count > 1
      ? `Waiting for ${names[0]}, the last of ${count} branches`
      : `Running ${listed(names)} at once`;
  const late = going.find((span) => isLate(t - span.start, span.usual));
  if (late) return { tone: "warn", headline, detail: `${late.step.name}: ${lateWords(late, t)}` };
  const again = going.find((span) => spanState(span, t) === "retry");
  if (again) {
    const why = again.step.tries.findLast((attempt) => attempt.error)?.error;
    return {
      tone: "warn",
      headline,
      detail: `${again.step.name} failed once${why ? ` (${why})` : ""} and is tried again.`,
    };
  }
  return { tone: "", headline, detail: `The next step starts when all ${count} are done.` };
}

function counted(states: SpanState[], ...which: SpanState[]): number {
  return states.filter((state) => which.includes(state)).length;
}

function sayMap(section: Section, t: number, run: LiveRun): Now {
  const { name } = section.step;
  if (section.state?.distributed) {
    return { tone: "", headline: `Running ${name}`, detail: "Its items run as executions of their own." };
  }
  const states = itemStates(section, t, run.states);
  const done = counted(states, "done");
  const failed = counted(states, "bad");
  const headline = `${name}: ${done.toLocaleString("en-US")} of ${section.total.toLocaleString("en-US")} items done, ${counted(states, "run", "retry")} running`;
  const again = states.flatMap((state, place) => (state === "retry" ? [String(place + 1)] : []));
  if (failed) return { tone: "bad", headline, detail: `${failed} failed.` };
  if (again.length) {
    const which = `${again.length === 1 ? "Item" : "Items"} ${listed(again)}`;
    return {
      tone: "warn",
      headline,
      detail: `${which} failed once and ${again.length === 1 ? "is" : "are"} tried again.`,
    };
  }
  return { tone: "", headline, detail: done ? "None has failed." : "The first items have just started." };
}

/** What it was doing at `t`; once that's past its end, how it went. */
export function sayAt(run: LiveRun, t: number): Now {
  const { verdict } = run.sample;
  if (run.end !== null && t >= run.end && verdict) return verdict;
  const section = run.sections.findLast((each) => each.step.offset <= t);
  if (!section) return { tone: "", headline: "Starting", detail: "Its first step is about to begin." };
  if (section.kind === "parallel") return sayParallel(section, t);
  if (section.kind === "map") return sayMap(section, t, run);
  return sayOne(section, t);
}

/** A task's clock at `t`: '4.0 s', 'try 2 · 1.2 s', 'retrying in 0.8 s', 'failed', 'stopped'. */
export function clockWords(span: Span, t: number): string {
  const state = spanState(span, t);
  if (state === "bad") return "failed";
  if (state === "stopped") return "stopped";
  if (state === "done") return secondsWords((span.end ?? t) - span.start);
  const next = retryAt(span, t);
  if (next !== null) return `retrying in ${secondsWords(Math.max(0, next - t))}`;
  const place = tryAt(span, t);
  return `${place ? `try ${place + 1} · ` : ""}${secondsWords(Math.max(0, t - span.start))}`;
}

/** How a task ended, as its lane closes. */
export function endingWords(span: Span): string {
  const { status, tries } = span.step;
  if (status === "failed") return tries.length > 1 ? `failed after ${tries.length} tries` : "failed";
  if (status === "stopped") return "stopped before it was done";
  return `done in ${secondsWords((span.end ?? span.start) - span.start)}`;
}

/** What a fork is, over its lanes. */
export function forkWords(section: Section): string {
  if (section.state?.distributed) {
    return "a distributed Map: its items run as executions of their own, which this log doesn't follow";
  }
  if (section.kind === "parallel") return `${section.total} branches at once`;
  const items = `${section.total.toLocaleString("en-US")} ${section.total === 1 ? "item" : "items"}`;
  if (section.isCrowd) {
    return `${items}, up to ${section.peak} at a time · three of them here, any others that go wrong on the right`;
  }
  return section.peak > 1 ? `${items}, up to ${section.peak} at a time` : items;
}

function parallelJoin(section: Section): string {
  const ends = new Map<number, Span>();
  for (const span of section.spans) {
    const before = ends.get(span.lane ?? 0);
    if (!before || (span.end ?? 0) > (before.end ?? 0)) ends.set(span.lane ?? 0, span);
  }
  const [last, second] = [...ends.values()].sort((a, b) => (b.end ?? 0) - (a.end ?? 0));
  const done = `All ${section.total} branches are done.`;
  if (!last || !second) return done;
  const waited = secondsWords((last.end ?? 0) - (second.end ?? 0));
  return `${done} ${last.step.name} came last: the others waited ${waited} for it${ends.size > 2 ? " or longer" : ""}.`;
}

/** What a fork came to, once it's over. */
export function joinWords(section: Section): string {
  const stopped = section.spans.filter((span) => span.step.status === "stopped").length;
  const broken = section.spans.find((span) => span.step.status === "failed");
  if (section.step.status === "failed") {
    const who = broken ? `${broken.item === null ? broken.step.name : `Item ${broken.item}`} failed, so ` : "";
    const cut = stopped ? ` and stopped the ${stopped === 1 ? "one" : stopped} still running` : "";
    return `${who}${section.step.name} failed${cut}.`;
  }
  if (section.step.status === "stopped") return `${section.step.name} was stopped before it was done.`;
  if (section.kind === "parallel") return parallelJoin(section);
  const again = new Set(section.spans.filter((span) => span.step.tries.length > 1).map((span) => span.item));
  const took = secondsWords((section.step.end ?? 0) - section.step.offset);
  const tried = again.size === 1 ? ` Item ${[...again][0]} needed a second try.` : "";
  const manyTried = again.size > 1 ? ` ${again.size} of them needed more than one try.` : "";
  return `All ${section.total.toLocaleString("en-US")} items are done in ${took}.${tried || manyTried}`;
}

/** Under the clock: how much longer it may take, going by its last executions. */
export function leftWords(run: LiveRun, t: number): string {
  const usual = run.sample.usual_seconds;
  if (run.end !== null && t >= run.end) return usual === null ? "in all" : `in all, usually ${secondsWords(usual)}`;
  if (usual === null) return "so far";
  return t < usual ? `usually done in ${secondsWords(usual)}` : `longer than usual (${secondsWords(usual)})`;
}

/** How fresh both reads are, `now` being the server's clock. */
export function freshWords(sample: LiveExecution, now: number): string {
  if (sample.settled) return "Ended, every line is in";
  if (sample.execution.stop) return "Ended, reading its last lines";
  if (!sample.logs_read_at) return "No log read yet";
  const ago = Math.max(0, Math.round((now - Date.parse(sample.logs_read_at)) / 1000));
  return `Logs read ${ago} s ago`;
}

/** What isn't in the log, a sentence each. */
export function gapWords(sample: LiveExecution): string[] {
  const gaps = Object.entries(sample.notes).map(([name, why]) => `${name}: ${causeWords(why)}`);
  if (sample.functions_left_out) {
    gaps.push(`${sample.functions_left_out} more functions it called aren't read: the ones it called last are.`);
  }
  if (sample.lines_left_out) {
    gaps.push(
      `${sample.lines_left_out.toLocaleString("en-US")} older lines are left out: open a function's Logs for them.`,
    );
  }
  if (sample.steps_left_out)
    gaps.push(`Its first ${sample.steps_left_out.toLocaleString("en-US")} steps are left out.`);
  return gaps;
}
