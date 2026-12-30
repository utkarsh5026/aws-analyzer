/**
 * One execution beside another, pure: where the comparison is read, the executions to pick from, how a state ran in
 * a few words, and which rows show when only what differs is asked for.
 */

import type {
  ComparedStep,
  ExecutionComparison,
  InputDifference,
  PageExecution,
  StateRuns,
} from "../api/stepfunctions";
import { DEFAULT_DAYS } from "./apiPage";
import { type DayWindow, dayQuery } from "./dayWindow";
import { EXPRESS_MARK } from "./executionPage";
import { startedWords } from "./executions";
import { STEPFUNCTIONS, secondsWords, statusTone, statusWords } from "./machinePage";
import { type MenuGroup, type MenuOption, oneGroup, plainOption } from "./menu";

const USUAL: DayWindow = { days: DEFAULT_DAYS };
/** With more states than this, the table opens on the ones that differ. */
const MOST_AT_ONCE = 15;
const LEAST_BAR = 1.5;
const PERCENT = 100;

export const INPUT_WORDS: Record<InputDifference["kind"], string> = {
  missing: "missing here",
  extra: "only here",
  empty: "empty here",
  type: "another type",
};

const BAD_KINDS = new Set(["failed", "unfinished"]);
const NOTABLE_KINDS = new Set(["retried", "slower"]);

/** What to compare: the state machine, the execution, what to put beside it ('' for the last that succeeded). */
export interface CompareAsk {
  machine: string;
  execution: { name: string; arn: string; start?: string | null };
  other: string;
  days?: DayWindow;
}

/** Where a comparison is read; an Express execution also sends when it started, where its log lines are. */
export function compareAddress({ machine, execution, other, days = USUAL }: CompareAsk): string {
  const query = new URLSearchParams({ machine, ref: execution.arn || execution.name, ...dayQuery(days) });
  if (other) query.set("other", other);
  if (execution.start && execution.arn.includes(EXPRESS_MARK)) query.set("started", execution.start);
  return `api/${STEPFUNCTIONS}/compare?${query.toString()}`;
}

/** What the address calls an execution: its name, or an Express one's ARN, since its name may not be its own alone. */
export function referenceOf(execution: PageExecution): string {
  return execution.arn.includes(EXPRESS_MARK) ? execution.arn : execution.name;
}

/** An execution as a line of a menu: its name, how it ended and why, and when it started at the right. */
export function executionOption(execution: PageExecution, value: string, now = Date.now()): MenuOption {
  const took = execution.seconds === null ? "" : secondsWords(execution.seconds);
  return {
    ...plainOption(value, execution.name, startedWords(execution.start, now)),
    isName: true,
    note: [statusWords(execution.status), took, execution.error].filter(Boolean).join(" · "),
  };
}

/** What an execution can be put beside: the last that succeeded, by itself, then the others. */
export function besideMenu(found: ExecutionComparison, other: string, now = Date.now()): MenuGroup[] {
  const usual = found.other && !other ? found.other.name : "";
  const words = "The last that succeeded";
  const first = {
    ...plainOption("", words),
    note: usual || "Before this one",
    short: usual ? `${words}: ${usual}` : words,
  };
  const listed = pickable(found.others, other ? found.other : null);
  return [
    ...oneGroup([first]),
    { title: "Another execution", options: listed.map((each) => executionOption(each, referenceOf(each), now)) },
  ].filter((group) => group.options.length);
}

/** The executions the flow can be drawn for: the ones that failed, then the rest. */
export function drawnMenu(recent: PageExecution[], now = Date.now()): MenuGroup[] {
  const isBad = (execution: PageExecution) => statusTone(execution.status) === "bad";
  const options = (kept: PageExecution[]) => kept.map((each) => executionOption(each, each.name, now));
  return [
    { title: "Didn't succeed", options: options(recent.filter(isBad)) },
    { title: "Succeeded or running", options: options(recent.filter((each) => !isBad(each))) },
  ].filter((group) => group.options.length);
}

/** The executions the picker lists: `others`, and the one beside it when it's older than they go. */
export function pickable(others: PageExecution[], other: PageExecution | null): PageExecution[] {
  if (!other || others.some((execution) => execution.arn === other.arn)) return others;
  return [...others, other];
}

/** How a state ran: '4.0 s, 3 tries', 'failed after 1.8 s', 'never finished', '29 s over 3 runs'; '—' when it didn't. */
export function runsWords(runs: StateRuns | null): string {
  if (!runs) return "—";
  const took = secondsWords(runs.seconds);
  if (runs.error) return `failed after ${took}`;
  if (runs.unfinished) return "never finished";
  const times = runs.count > 1 ? ` over ${runs.count} runs` : "";
  const tries = runs.retries ? `, ${runs.retries + runs.count} tries` : "";
  return `${took}${times}${tries}`;
}

/** A difference's tone: 'bad' for the state that stopped it, 'warn' for retries and slowness, 'idle' for the same. */
export function differenceTone(step: ComparedStep): string {
  if (BAD_KINDS.has(step.kind)) return "bad";
  if (NOTABLE_KINDS.has(step.kind)) return "warn";
  return step.kind === "same" ? "idle" : "";
}

/** The longest any state took in either execution, which the bars are drawn against. */
export function longestOf(steps: ComparedStep[]): number {
  return Math.max(0, ...steps.flatMap((step) => [step.this?.seconds ?? 0, step.other?.seconds ?? 0]));
}

/** A state's bar as a percent of the longest; 0 for one that didn't run, or never finished. */
export function barWidth(runs: StateRuns | null, longest: number): number {
  if (!runs || runs.unfinished || longest <= 0) return 0;
  return Math.max(LEAST_BAR, (runs.seconds / longest) * PERCENT);
}

/** Whether the table opens on only what differs: there are too many states to read, and some do differ. */
export function opensOnDifferences(steps: ComparedStep[]): boolean {
  return steps.length > MOST_AT_ONCE && steps.some((step) => step.kind !== "same");
}
