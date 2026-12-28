/**
 * Running a step's Lambda function again from an execution, pure: the function's Invoke tab with the step named in the
 * address (never the event itself, which can be 6 MB), where that step is read from, and how the call made here
 * compares with how the step went.
 */

import type { InvokePage } from "../api/invoke";
import type { ExecutionCommand, ExecutionView, StepDetail } from "../api/stepfunctions";
import { EXPRESS_MARK, executionOfArn, executionPage } from "./executionPage";
import { secondsWords } from "./machinePage";
import { functionPage, INVOKE_TAB } from "./pages";

const REDRIVE = "Redrive it";
const MS_PER_SECOND = 1000;

/** The function's Invoke tab holding the event this step sent it; '' for a step whose event isn't known. */
export function invokeAgainPage(view: ExecutionView, step: StepDetail): string {
  if (!step.function || !step.event) return "";
  const { arn, name, start } = view.execution;
  const isExpress = arn.includes(EXPRESS_MARK);
  const options: Record<string, string> = {
    machine: view.machine,
    execution: isExpress ? arn : name,
    step: String(step.index),
  };
  if (isExpress && start) options.started = start;
  return functionPage(step.function, INVOKE_TAB, options);
}

/** Where the execution an Invoke tab's address names is read; null when it names none. */
export function askedStepAddress(args: Record<string, string>): string | null {
  const { machine, execution, step, started } = args;
  if (!machine || !execution || !step) return null;
  const query = new URLSearchParams({ machine, ref: execution });
  if (started) query.set("started", started);
  return `api/stepfunctions/execution?${query.toString()}`;
}

/** The step whose event the Invoke tab opened with. */
export interface AskedStep {
  view: ExecutionView;
  step: StepDetail;
}

/** That step, when the execution has it and it called this function. */
export function askedStep(view: ExecutionView | null, args: Record<string, string>, name: string): AskedStep | null {
  const step = view?.steps.find((each) => String(each.index) === args.step);
  return view && step?.event && step.function === name ? { view, step } : null;
}

/** The step on its execution's own page. */
export function askedStepPage({ view, step }: AskedStep): string {
  const { arn, name, start } = view.execution;
  const ref = arn.includes(EXPRESS_MARK) ? { ...executionOfArn(arn), start } : { name, arn, start };
  return executionPage(view.machine, ref, String(step.index));
}

/** One side of then and now: how the function did, in a word, its error and how long it took. */
export interface Outcome {
  title: string;
  isOk: boolean;
  words: string;
  error: string;
  took: string;
}

export function outcomeThen({ view, step }: AskedStep): Outcome {
  const isOk = step.status !== "failed";
  const last = step.attempts.at(-1);
  const tries = step.attempts.length > 1 ? `, after ${step.attempts.length} tries` : "";
  return {
    title: `In ${view.execution.name}`,
    isOk,
    words: `${isOk ? "Worked" : "Failed"}${tries}`,
    error: step.error,
    took: secondsWords(last?.seconds ?? step.seconds),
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
    isOk: page.ok,
    words: page.ok ? "Worked" : "Failed",
    error: errorNow(page),
    took: page.duration_ms === null ? "" : secondsWords(page.duration_ms / MS_PER_SECOND),
  };
}

/** What then and now say together, and the redrive that carries the execution on once the function works. */
export interface Reading {
  headline: string;
  detail: string;
  redrive: ExecutionCommand | undefined;
}

export function readThenNow(asked: AskedStep, page: InvokePage, wasEdited: boolean): Reading {
  const { view, step } = asked;
  const failedThen = step.status === "failed";
  const name = view.execution.name;
  if (page.ok && failedThen && wasEdited) {
    return {
      headline: "It works with your edits",
      detail: `Redriving ${name} would send the old event, which failed: fix what makes that event, then start it again.`,
      redrive: undefined,
    };
  }
  if (page.ok && failedThen) {
    return {
      headline: "The same event works now",
      detail: `Redrive ${name} to carry it on from ${step.name}. That calls ${step.function} once more with this event.`,
      redrive: view.commands.find((command) => command.label === REDRIVE),
    };
  }
  if (page.ok) return { headline: "It worked again, as it did in the execution", detail: "", redrive: undefined };
  if (failedThen && errorNow(page) !== step.error) {
    return {
      headline: "It still fails, with another error",
      detail: "Redriving now would most likely stop at this one.",
      redrive: undefined,
    };
  }
  const detail = failedThen
    ? "So it isn't a passing fault: the event or the code has to change before a redrive helps."
    : "It worked in the execution, so something it uses, or its code, has changed since.";
  return { headline: failedThen ? "It fails again, the same way" : "It fails now", detail, redrive: undefined };
}
