/**
 * One execution's own page (`#/stepfunctions/@execution/ord-7f3a?machine=order-pipeline`), pure: its address, where
 * it's read, and the steps beside the one picked. An Express execution can't be found by its name, so its address
 * also holds its ARN (ref=) and when it started, which is where its log lines are.
 */

import type { PageExecution, StepDetail } from "../api/stepfunctions";
import { DEFAULT_DAYS } from "./apiPage";
import { type DayWindow, dayArgs } from "./dayWindow";
import { STEPFUNCTIONS } from "./machinePage";
import { pageRoute, type Route } from "./route";

const USUAL: DayWindow = { days: DEFAULT_DAYS };
export const EXECUTION_KIND = "execution";

export const EXPRESS_MARK = ":express:";

/** What an address needs to know of an execution: a listed one has it all, one a step started only its ARN. */
export interface ExecutionRef {
  name: string;
  arn: string;
  start?: string | null;
}

/** Whether an execution's end can be waited for: it's running, and a Standard one, which can be asked for by name. */
export function canTellEnd(execution: PageExecution): boolean {
  return execution.status === "RUNNING" && !execution.arn.includes(EXPRESS_MARK);
}

/** The execution an ARN names ('...:execution:refunds:r-1', '...:express:refunds:r-1:<id>' -> 'r-1'). */
export function executionOfArn(arn: string): ExecutionRef {
  const parts = arn.split(":");
  return { name: parts.at(arn.includes(EXPRESS_MARK) ? -2 : -1) ?? arn, arn };
}

/** An execution's own page, on a step (by index) when one is picked; `days` is for its link back to the list. */
export function executionPage(machine: string, execution: ExecutionRef, step = "", days: DayWindow = USUAL): string {
  const isExpress = execution.arn.includes(EXPRESS_MARK);
  return pageRoute(STEPFUNCTIONS, EXECUTION_KIND, execution.name, {
    machine,
    ref: isExpress ? execution.arn : "",
    started: isExpress ? (execution.start ?? "") : "",
    ...dayArgs(days, DEFAULT_DAYS),
    step,
  });
}

/** The execution as the agent is asked about it: a name its tools take, and the page it's on. */
export function investigatedAs(route: Route): {
  name: string;
  page: { kind: string; address: string; title: string };
} {
  const { machine = "", ref = "", started = "" } = route.args;
  const address = executionPage(machine, { name: route.name, arn: ref, start: started });
  return { name: ref || `${machine}/${route.name}`, page: { kind: EXECUTION_KIND, address, title: route.name } };
}

/** The same page on another step. */
export function onStep(route: Route, step: string): string {
  return pageRoute(route.service, EXECUTION_KIND, route.name, { ...route.args, step });
}

/** The page's tabs: its logs as they come, its steps with their data, and it beside another execution. */
export const LOGS_VIEW = "logs";
export const STEPS_VIEW = "steps";
export const COMPARE_VIEW = "compare";

export const EXECUTION_TABS: { key: string; title: string; about: string }[] = [
  { key: LOGS_VIEW, title: "Logs", about: "Every step's log lines on one clock, side by side, live while it runs" },
  { key: STEPS_VIEW, title: "Steps", about: "The path it took, where its time went, each step's input and output" },
  { key: COMPARE_VIEW, title: "Compare", about: "What sets it apart from one that succeeded, or any other you pick" },
];

/** The tab an address shows: the one it names, else the logs of an execution that's running and the steps of one that
 *  isn't; '' while that isn't known. */
export function viewOf(route: Route, status: string | undefined): string {
  const named = EXECUTION_TABS.find((tab) => tab.key === route.args.view);
  if (named) return named.key;
  if (status === undefined) return "";
  return status === "RUNNING" ? LOGS_VIEW : STEPS_VIEW;
}

/** The same page on another of its tabs. */
export function onView(route: Route, view: string): string {
  return pageRoute(route.service, EXECUTION_KIND, route.name, { ...route.args, view });
}

/** The same page beside another execution (the last that succeeded before it when ''). */
export function besideOther(route: Route, other: string): string {
  return pageRoute(route.service, EXECUTION_KIND, route.name, { ...route.args, view: COMPARE_VIEW, other });
}

/** The logs tab of the page an address opens. */
export function logsOf(address: string): string {
  return `${address}${address.includes("?") ? "&" : "?"}view=${LOGS_VIEW}`;
}

/** The live stream of the page's execution; null when its address names no state machine. */
export function executionStreamAddress(route: Route): string | null {
  const { machine, ref, started } = route.args;
  if (!machine) return null;
  const query = new URLSearchParams({ machine, ref: ref || route.name });
  if (started) query.set("started", started);
  return `api/live/${STEPFUNCTIONS}/execution?${query.toString()}`;
}

/** Where the page's execution is read; null when its address names no state machine. */
export function executionReadAddress(route: Route): string | null {
  const { machine, ref, started } = route.args;
  if (!machine) return null;
  const query = new URLSearchParams({ machine, ref: ref || route.name });
  if (started) query.set("started", started);
  return `api/${STEPFUNCTIONS}/execution?${query.toString()}`;
}

/** The step entered before or after one (`by` -1 or 1), or undefined at the ends. */
export function stepBeside(steps: StepDetail[], step: StepDetail, by: number): StepDetail | undefined {
  const at = steps.findIndex((each) => each.index === step.index);
  return at < 0 ? undefined : steps[at + by];
}

/** The step that took longest, among those not inside a Map or Parallel; undefined when none has ended. */
export function slowestStep(steps: StepDetail[]): StepDetail | undefined {
  const timed = steps.filter((step) => step.depth === 0 && step.seconds !== null);
  return timed.reduce<StepDetail | undefined>(
    (slowest, step) => ((step.seconds ?? 0) > (slowest?.seconds ?? 0) ? step : slowest),
    undefined,
  );
}

/** Which of a state's runs a step is, when it ran more than once ('run 2 of 3'), else ''. */
export function runWords(steps: StepDetail[], step: StepDetail): string {
  const runs = steps.filter((each) => each.name === step.name);
  if (runs.length < 2) return "";
  return `run ${runs.findIndex((each) => each.index === step.index) + 1} of ${runs.length}`;
}
