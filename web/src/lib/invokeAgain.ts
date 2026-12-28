/**
 * Running a step's Lambda function again from an execution, pure: the function's Invoke tab with the step named in the
 * address (never the event itself, which can be 256 KB), where its event is read from, whether the event was edited,
 * and how the call made here compares with how the step went.
 */

import type { InvokePage, InvokeSetup } from "../api/invoke";
import type { ExecutionView, StepDetail, StepEvent } from "../api/stepfunctions";
import { EXPRESS_MARK, type ExecutionRef, executionPage } from "./executionPage";
import { secondsWords } from "./machinePage";
import { functionPage, INVOKE_TAB } from "./pages";
import { startPage } from "./startExecution";

const MS_PER_SECOND = 1000;

/** The function's Invoke tab holding the event this step sent it; '' for a step that has none to run again. */
export function invokeAgainPage(view: ExecutionView, step: StepDetail): string {
  if (!step.again || step.again.problem) return "";
  const { arn, name, start } = view.execution;
  const isExpress = arn.includes(EXPRESS_MARK);
  const options: Record<string, string> = {
    machine: view.machine,
    execution: isExpress ? arn : name,
    step: String(step.index),
    state: step.name,
  };
  if (isExpress && start) options.started = start;
  return functionPage(step.again.target, INVOKE_TAB, options);
}

/** Where the event of the step an Invoke tab's address names is read; null when it names none. */
export function stepEventAddress(args: Record<string, string>): string | null {
  const { machine, execution, step, state, started } = args;
  if (!machine || !execution || !step) return null;
  const query = new URLSearchParams({ machine, ref: execution, step });
  if (state) query.set("state", state);
  if (started) query.set("started", started);
  return `api/stepfunctions/step-event?${query.toString()}`;
}

function executionOf(from: StepEvent): ExecutionRef {
  return { name: from.execution, arn: from.execution_arn, start: from.execution_start };
}

/** The step on its execution's own page. */
export function stepPage(from: StepEvent): string {
  return executionPage(from.machine, executionOf(from), String(from.step));
}

/** What the tab runs at first, as the setup names it: the alias or version the step called, when it's still there. */
export function openingQualifier(setup: InvokeSetup, from: StepEvent | null): string {
  const names = setup.qualifiers.map((each) => each.name);
  const usual = names[0] ?? "$LATEST";
  return from?.qualifier && names.includes(from.qualifier) ? from.qualifier : usual;
}

/** What to know about the alias or version the step called when the tab can't pick it; '' when it can. */
export function qualifierNote(setup: InvokeSetup, from: StepEvent): string {
  const opening = openingQualifier(setup, from);
  if (!from.qualifier || opening === from.qualifier) return "";
  return `The step called ${from.qualifier}, which isn't among the function's versions and aliases read, so ${opening} is picked.`;
}

function asWritten(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text));
  } catch {
    return text;
  }
}

/** Whether two events hold the same thing, however they're indented. */
export function isSameEvent(one: string, other: string): boolean {
  return one === other || asWritten(one) === asWritten(other);
}

/** One side of then and now: how the function did, in a word, its tone, its error and how long it took. */
export interface Outcome {
  title: string;
  tone: "ok" | "bad" | "";
  words: string;
  error: string;
  took: string;
}

const THEN: Record<string, { tone: Outcome["tone"]; words: string }> = {
  ok: { tone: "ok", words: "Worked" },
  failed: { tone: "bad", words: "Failed" },
  sent: { tone: "", words: "Sent, without waiting for its answer" },
  running: { tone: "", words: "Hadn't finished" },
};

export function outcomeThen(from: StepEvent): Outcome {
  const { tone, words } = THEN[from.outcome] ?? { tone: "", words: from.outcome };
  return {
    title: `In ${from.execution}`,
    tone,
    words: from.tries > 1 ? `${words}, after ${from.tries} tries` : words,
    error: from.error,
    took: from.seconds === null || from.outcome === "sent" ? "" : secondsWords(from.seconds),
  };
}

/** The error a failed call answered with ('KeyError'), else Lambda's own word for it ('Unhandled'). */
function errorNow(page: InvokePage): string {
  if (page.ok) return "";
  const answer = page.answer;
  const named = answer && typeof answer === "object" && "errorType" in answer ? answer.errorType : "";
  return typeof named === "string" && named ? named : page.function_error;
}

export function outcomeNow(page: InvokePage, wasEdited: boolean): Outcome {
  return {
    title: wasEdited ? "Just now, with your edits" : "Just now, same event",
    tone: page.ok ? "ok" : "bad",
    words: page.ok ? "Worked" : "Failed",
    error: errorNow(page),
    took: page.duration_ms === null ? "" : secondsWords(page.duration_ms / MS_PER_SECOND),
  };
}

/** What then and now say together, and how to carry the execution on: a command to copy, or the Start tab. */
export interface Reading {
  headline: string;
  detail: string;
  redrive: string;
  startAgain: string;
}

function reading(headline: string, detail = "", next: Partial<Reading> = {}): Reading {
  return { headline, detail, redrive: "", startAgain: "", ...next };
}

function worksNow(from: StepEvent, wasEdited: boolean): Reading {
  const again = from.execution_failed ? { startAgain: startPage(from.machine, executionOf(from)) } : {};
  if (wasEdited) {
    const fix = `${from.execution} sent the event without them: fix what makes it`;
    return reading(
      "It works with your edits",
      from.execution_failed ? `${fix}, then start the execution again.` : `${fix}.`,
      again,
    );
  }
  const headline = "The same event works now";
  if (from.redrive) {
    const detail = `Redrive ${from.execution} to carry it on from ${from.state}. That calls ${from.function} once more with this event.`;
    return reading(headline, detail, { redrive: from.redrive });
  }
  if (!from.execution_failed) return reading(headline);
  const why = from.was_caught
    ? `The flow caught this error and moved on, so a redrive wouldn't come back to ${from.state}.`
    : `${from.execution} can't be redriven.`;
  return reading(headline, `${why} Start it again with the same input instead.`, again);
}

function failsNow(from: StepEvent, page: InvokePage, wasEdited: boolean): Reading {
  if (from.outcome === "ok") {
    return wasEdited
      ? reading("It fails with your edits", "The event as the step sent it worked.")
      : reading("It fails now", "The same event worked then, so its code, or something it uses, has changed since.");
  }
  if (from.outcome !== "failed") return reading("It fails with this event");
  if (errorNow(page) !== from.error) {
    return reading("It still fails, with another error", "Carrying the execution on now would most likely stop here.");
  }
  if (wasEdited) return reading("It still fails, with the same error");
  return reading(
    "It fails again, with the same error",
    "So it isn't a passing fault: the event or the code has to change first.",
  );
}

export function readThenNow(from: StepEvent, page: InvokePage, wasEdited: boolean): Reading {
  if (!page.ok) return failsNow(from, page, wasEdited);
  if (from.outcome === "failed") return worksNow(from, wasEdited);
  return reading(from.outcome === "ok" ? "It worked again" : "It works with this event");
}
