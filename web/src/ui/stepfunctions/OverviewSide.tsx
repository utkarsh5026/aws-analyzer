/**
 * A state machine's Overview side column, what supports the fixes at a glance: its newest executions (each one's
 * status, when it started and how long it took, opening its steps), what its states call, in
 * any service (each opening its own page), and what it costs a month.
 */

import type { MachineCallee, MachinePage, PageExecution } from "../../api/stepfunctions";
import { readAgo } from "../../lib/ago";
import { type DayWindow, lastDays } from "../../lib/dayWindow";
import { monthlyMoney } from "../../lib/functionList";
import { executionRoute, machinePage, secondsWords, statusTone, statusWords } from "../../lib/machinePage";
import { watchableCallees } from "../../lib/watchSets";
import { wall } from "../../watch";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { WatchAllButton } from "../watch/WatchAll";
import { CalleeName } from "./CalleeName";

const SIDE_NOTE = "tw:mt-2 tw:mb-0 tw:text-muted tw:text-[.78rem] tw:leading-normal";
const MOST_SHOWN = 8;
const DOT = "tw:inline-block tw:w-2 tw:h-2 tw:rounded-full tw:flex-none";

const TONE_COLOURS: Record<string, string> = { bad: "var(--bad)", ok: "var(--ok)", run: "var(--accent)" };

function ExecutionRow({ machine, execution }: { machine: string; execution: PageExecution }) {
  const tone = statusTone(execution.status);
  return (
    <li class="tw:py-1.5 tw:[&+&]:border-t tw:[&+&]:border-line">
      <a
        href={executionRoute(machine, execution.name)}
        class="tw:flex tw:items-center tw:gap-2 tw:no-underline tw:text-ink! tw:hover:text-accent!"
        title={execution.error ? `${execution.error}: ${execution.cause}` : statusWords(execution.status)}
      >
        <i class={DOT} style={{ background: TONE_COLOURS[tone] }} aria-hidden="true" />
        <span class="tw:font-mono tw:text-[.78rem] tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap tw:flex-1">
          {execution.name}
        </span>
        <span class="tw:text-[.74rem] tw:text-muted tw:[font-variant-numeric:tabular-nums]">
          {execution.status === "RUNNING" ? "running" : secondsWords(execution.seconds)}
        </span>
      </a>
      <p class={`tw:m-0 tw:text-[.74rem] ${tone === "bad" ? "tw:text-bad" : "tw:text-muted"}`}>
        {[
          statusWords(execution.status),
          execution.start ? readAgo(execution.start) : "",
          execution.error,
          execution.redrives ? `redriven ${execution.redrives}×` : "",
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
    </li>
  );
}

function Recent({ page }: { page: MachinePage }) {
  const shown = page.recent.slice(0, MOST_SHOWN);
  return (
    <section class={`${OV_PANEL} aa-sfn-recent ${OV_ENTER}`} style={{ "--aa-step": 6 }} aria-label="Latest executions">
      <div class={OV_PANEL_HEAD}>
        <h2>Latest executions</h2>
        <a href={machinePage(page.machine.name, "executions", page)} class="tw:text-[.78rem]">
          All of them
        </a>
      </div>
      {shown.length ? (
        <ul class="tw:m-0 tw:p-0 tw:list-none">
          {shown.map((execution) => (
            <ExecutionRow key={execution.arn} machine={page.machine.name} execution={execution} />
          ))}
        </ul>
      ) : (
        <p class={QUIET}>{recentMissing(page)}</p>
      )}
      {page.recent_from === "logs" ? <p class={SIDE_NOTE}>Read from its log group, as an Express workflow.</p> : null}
    </section>
  );
}

function recentMissing(page: MachinePage): string {
  if (page.errors.executions) return `Its executions couldn't be read (${page.errors.executions}).`;
  if (!page.machine.keeps_history) return "An Express workflow with logging off keeps no record of its executions.";
  return `None started in ${lastDays(page)}.`;
}

function CalleeRow({ item, days }: { item: MachineCallee; days: DayWindow }) {
  return (
    <li class="tw:py-1.5 tw:border-t tw:border-line tw:first:border-t-0 tw:min-w-0">
      <CalleeName callee={item.callee} days={days} />
      <p class="tw:m-0 tw:mt-0.5 tw:text-[.74rem] tw:text-muted tw:[overflow-wrap:anywhere]">
        {[item.callee.title, item.actions.join(", "), `in ${item.states.join(", ")}`].filter(Boolean).join(" · ")}
      </p>
    </li>
  );
}

function Callees({ page }: { page: MachinePage }) {
  const { callees } = page;
  if (!callees.length) return null;
  const rows = (items: MachineCallee[]) => (
    <ul class="tw:m-0 tw:p-0 tw:list-none">
      {items.map((item) => (
        <CalleeRow
          key={`${item.callee.kind}|${item.callee.reference}|${item.callee.chosen_by}|${item.states[0]}`}
          item={item}
          days={page}
        />
      ))}
    </ul>
  );
  const more = callees.slice(MOST_SHOWN);
  const watchable = watchableCallees(callees, wall.value?.kinds ?? [], page);
  const itself = { kind: "state machine", name: page.machine.name };
  return (
    <section class={`${OV_PANEL} aa-sfn-calls ${OV_ENTER}`} style={{ "--aa-step": 7 }} aria-label="What it calls">
      <div class={OV_PANEL_HEAD}>
        <h2>What it calls</h2>
        <span>{`${callees.length}`}</span>
      </div>
      {rows(callees.slice(0, MOST_SHOWN))}
      {more.length ? (
        <details>
          <summary class="tw:cursor-pointer tw:text-[.8rem] tw:text-muted">{`${more.length} more`}</summary>
          {rows(more)}
        </details>
      ) : null}
      {watchable.length ? (
        <div class="tw:mt-2.5">
          <WatchAllButton things={[itself, ...watchable.filter((thing) => thing.name !== itself.name)]} />
        </div>
      ) : null}
    </section>
  );
}

function costWords(page: MachinePage): string {
  if (page.monthly === null) return "Its numbers couldn't be read, so its cost can't be worked out.";
  if (page.machine.type === "EXPRESS") {
    return "Express: requests and GB-seconds at the smallest memory, at the pace of the page's days.";
  }
  return `About ${page.transitions} state transitions an execution, at the pace of the page's days. ${page.cost_note}`;
}

function Cost({ page }: { page: MachinePage }) {
  return (
    <section class={`${OV_PANEL} aa-sfn-cost ${OV_ENTER}`} style={{ "--aa-step": 8 }} aria-label="Cost">
      <div class={OV_PANEL_HEAD}>
        <h2>{`${monthlyMoney(page.monthly)} a month`}</h2>
        <span>estimate</span>
      </div>
      <p class={SIDE_NOTE}>{costWords(page)}</p>
    </section>
  );
}

/** The side column: the newest executions, what its states call, and what it costs. */
export function OverviewSide({ page }: { page: MachinePage }) {
  return (
    <aside class="aa-sfn-side tw:sticky tw:top-4 tw:flex tw:flex-col tw:gap-4.5 tw:min-w-0">
      <Recent page={page} />
      <Callees page={page} />
      <Cost page={page} />
    </aside>
  );
}
