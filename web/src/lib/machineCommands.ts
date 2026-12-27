/**
 * Where Step Functions' commands went. Each is a place on a page now, so an address or a call that names one opens it:
 * overview() the State machines list, state_machine() a state machine's page, graph() its Overview coloured the way
 * asked, executions() and failures() their tabs, execution() that execution's own page and compare() its Compare tab.
 */

import type { Action } from "../blocks/types";
import { DEFAULT_DAYS, daysOf, MOST_DAYS } from "./apiPage";
import type { DayWindow } from "./dayWindow";
import { COMPARE_VIEW, type ExecutionRef, executionOfArn, executionPage, onView } from "./executionPage";
import { EXECUTIONS_TAB } from "./executions";
import {
  BY_EXECUTION,
  BY_FAILURES,
  BY_TIMINGS,
  FAILURES_TAB,
  MACHINES_PAGE,
  machinePage,
  STEPFUNCTIONS,
} from "./machinePage";
import { parseRoute, routeFor } from "./route";

const MACHINE_IN_ARN = 6;
const DAYS_PER_UNIT: Record<string, number> = { m: 1 / 1440, h: 1 / 24, d: 1, w: 7 };

/** What each command calls the arguments a call gives in order. */
const IN_ORDER: Record<string, string[]> = {
  overview: ["days"],
  state_machine: ["name", "days"],
  graph: ["name"],
  executions: ["name", "status", "since"],
  failures: ["name", "since"],
  execution: ["ref", "machine"],
  compare: ["execution", "other"],
};

/** The Executions tab's chip for a status as executions() takes it. */
const CHIP_OF_STATUS: Record<string, string> = {
  failed: "failed",
  timed_out: "failed",
  aborted: "failed",
  running: "running",
  succeeded: "succeeded",
};

/** The commands this module knows a place for: every one Step Functions has on the page. */
export const MACHINE_COMMANDS = Object.keys(IN_ORDER);

/** The days a command reads: its since= as the notebook writes it, or a day with its until=. */
function daysOfCommand(args: Record<string, string>): DayWindow {
  return args.since?.includes("-") ? daysOf(args) : { days: daysOfSince(args.since) };
}

/** A window as the notebook writes it ('7d', '36h', '30') in whole days a page can read; the usual ones otherwise. */
export function daysOfSince(since: string | undefined): number {
  const [, amount = "", unit = "d"] = /^(\d+)\s*([mhdw])?$/i.exec((since ?? "").trim()) ?? [];
  if (!amount) return DEFAULT_DAYS;
  const days = Math.ceil(Number(amount) * (DAYS_PER_UNIT[unit.toLowerCase()] ?? 1));
  return Math.min(MOST_DAYS, Math.max(1, days));
}

/** An execution and its state machine from 'machine/name', an ARN, or a name with `machine` beside it. */
export function readReference(ref: string, machine = ""): { machine: string; execution: ExecutionRef } {
  if (ref.startsWith("arn:"))
    return { machine: ref.split(":")[MACHINE_IN_ARN] ?? machine, execution: executionOfArn(ref) };
  const slash = ref.indexOf("/");
  if (slash < 0) return { machine, execution: { name: ref, arn: "" } };
  return { machine: ref.slice(0, slash), execution: { name: ref.slice(slash + 1), arn: "" } };
}

function isSet(flag: string | undefined): boolean {
  return Boolean(flag) && flag?.toLowerCase() !== "false" && flag !== "None";
}

function graphOptions(args: Record<string, string>): Record<string, string> {
  if (args.execution) return { by: BY_EXECUTION, execution: readReference(args.execution).execution.name };
  if (isSet(args.failures)) return { by: BY_FAILURES };
  return isSet(args.timings) ? { by: BY_TIMINGS } : {};
}

function executionPlace(ref: string, args: Record<string, string>): string | null {
  const { machine, execution } = readReference(ref, args.machine);
  return machine && execution.name ? executionPage(machine, execution) : null;
}

function comparePlace(args: Record<string, string>): string | null {
  const page = executionPlace(args.execution ?? "", args);
  if (!page) return null;
  const route = parseRoute(page);
  const other = args.other ? readReference(args.other).execution : null;
  return onView({ ...route, args: { ...route.args, other: other?.arn || other?.name || "" } }, COMPARE_VIEW);
}

function placeOnMachine(command: string, args: Record<string, string>): string | null {
  const name = args.name ?? "";
  if (!name) return null;
  const status = CHIP_OF_STATUS[(args.status ?? "").toLowerCase()] ?? "";
  if (command === "graph") return machinePage(name, "", { days: DEFAULT_DAYS }, graphOptions(args));
  if (command === "executions") return machinePage(name, EXECUTIONS_TAB, daysOfCommand(args), { status });
  if (command === "failures") return machinePage(name, FAILURES_TAB, daysOfCommand(args));
  return command === "state_machine" ? machinePage(name, "", { days: daysOfSince(args.days) }) : null;
}

/** The place a command's form texts open; the State machines list when they don't say which thing. */
export function placeOfCommand(command: string, args: Record<string, string>): string {
  const place =
    command === "execution"
      ? executionPlace(args.ref ?? "", args)
      : command === "compare"
        ? comparePlace(args)
        : placeOnMachine(command, args);
  return place ?? routeFor(STEPFUNCTIONS, MACHINES_PAGE);
}

/** The place a call in a report opens, or null for a CLI command or one that isn't Step Functions'. */
export function placeOfCall(action: Action): string | null {
  const names = action.command ? IN_ORDER[action.command] : undefined;
  if (action.cli || !action.command || !names) return null;
  const args: Record<string, string> = {};
  for (const [index, value] of (action.args ?? []).entries()) {
    const name = names[index];
    if (name) args[name] = String(value);
  }
  for (const [name, value] of Object.entries(action.kwargs ?? {})) args[name] = String(value);
  return placeOfCommand(action.command, args);
}
