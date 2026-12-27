/**
 * The Start tab of a state machine's page, pure: its address, with the execution to start again when there's one,
 * where what it starts from is read, whether the name typed can be used, and how the execution just started is doing.
 */

import type { ExecutionView, StartedExecution, StartingInput, StartSetup } from "../api/stepfunctions";
import { DEFAULT_DAYS } from "./apiPage";
import type { DayWindow } from "./dayWindow";
import type { ExecutionRef } from "./executionPage";
import { machinePage, START_TAB, STEPFUNCTIONS } from "./machinePage";

const USUAL: DayWindow = { days: DEFAULT_DAYS };
export const EMPTY_INPUT = "{}";

const EXPRESS_MARK = ":express:";
const BAD_IN_NAME = /[\s<>{}[\]?*"#%\\^|~`$&,;:/]/;
const OPEN = new Set(["RUNNING", "PENDING_REDRIVE"]);

/** The Start tab, with an execution's input when one is to be started again. */
export function startPage(machine: string, execution?: ExecutionRef, days: DayWindow = USUAL): string {
  if (!execution) return machinePage(machine, START_TAB, days);
  const isExpress = execution.arn.includes(EXPRESS_MARK);
  const options: Record<string, string> = { execution: isExpress ? execution.arn : execution.name };
  if (isExpress && execution.start) options.started = execution.start;
  return machinePage(machine, START_TAB, days, options);
}

/** Where the tab posts a start, and with a query reads what it starts from. */
export function startAddress(machine: string): string {
  return `api/${STEPFUNCTIONS}/start/${encodeURIComponent(machine)}`;
}

/** The address of whether an execution would be allowed all the way. */
export function startAccessAddress(machine: string): string {
  return `api/${STEPFUNCTIONS}/start-access/${encodeURIComponent(machine)}`;
}

export function startSetupAddress(machine: string, args: Record<string, string>): string {
  const query = new URLSearchParams();
  if (args.execution) query.set("execution", args.execution);
  if (args.started) query.set("started", args.started);
  const asked = query.toString();
  return asked ? `${startAddress(machine)}?${asked}` : startAddress(machine);
}

/** What the editor opens on: the input of the execution to start again, else an empty one, never another's. */
export function openingInput(setup: StartSetup): string {
  return setup.inputs.find((each) => each.kind === "asked")?.input ?? EMPTY_INPUT;
}

/** The one input the editor holds: the one picked when several are the same, else the first of them. */
export function inputInUse(setup: StartSetup, input: string, picked: string): StartingInput | undefined {
  const same = setup.inputs.filter((each) => each.input === input);
  return same.find((each) => each.label === picked) ?? same[0];
}

/** Why a name can't be an execution's; '' when it can, or when it's left empty. */
export function nameProblem(name: string, most: number): string {
  const typed = name.trim();
  if (typed.length > most) return `At most ${most} characters`;
  const bad = BAD_IN_NAME.exec(typed)?.[0];
  if (!bad) return "";
  return bad.trim() ? `A name can't hold ${bad}` : "A name can't hold spaces";
}

/** Where the execution just started is read, afresh each time. */
export function followAddress(machine: string, started: StartedExecution): string {
  const query = new URLSearchParams({ machine, ref: started.arn, started: started.start, refresh: "true" });
  return `api/${STEPFUNCTIONS}/execution?${query.toString()}`;
}

/** Whether an execution read has ended, so there's nothing left to follow. */
export function hasEnded(view: ExecutionView | null): boolean {
  return view !== null && !OPEN.has(view.execution.status);
}

/** How the execution just started is doing, before its history says more: a verdict like the page's others. */
export function startedVerdict(started: StartedExecution, setup: StartSetup) {
  if (started.was_running) {
    return {
      headline: `${started.name} was already running with this input`,
      detail: "Nothing new started: Step Functions gives back the one that has the same name and input.",
      tone: "warn",
    };
  }
  const detail = setup.keeps_history
    ? "Reading its first steps…"
    : "It's an Express workflow with logging off, so how it goes isn't kept anywhere to read.";
  return { headline: `Started ${started.name}`, detail, tone: "" };
}
