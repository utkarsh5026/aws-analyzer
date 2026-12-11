/**
 * A state machine's Overview side column, what supports the fixes at a glance: its newest executions (each one's
 * status, when it started and how long it took, opening its steps), what its states call (the Lambda functions and
 * state machines, each opening its own page), and what it costs a month.
 */

import type { MachinePage, PageExecution } from "../../api/stepfunctions";
import { readAgo } from "../../lib/ago";
import { monthlyMoney } from "../../lib/functionList";
import { executionRoute, machineName, machinePage, secondsWords, statusTone, statusWords } from "../../lib/machinePage";
import { pageRoute } from "../../lib/route";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";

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
        <a href={machinePage(page.machine.name, "executions", page.days)} class="tw:text-[.78rem]">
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
  return `None started in the last ${page.days} days.`;
}

function Callees({ page }: { page: MachinePage }) {
  const { functions, children } = page.machine;
  if (!(functions.length || children.length)) return null;
  return (
    <section class={`${OV_PANEL} aa-sfn-calls ${OV_ENTER}`} style={{ "--aa-step": 7 }} aria-label="What it calls">
      <div class={OV_PANEL_HEAD}>
        <h2>What it calls</h2>
        <span>{`${functions.length + children.length}`}</span>
      </div>
      <ul class="tw:m-0 tw:p-0 tw:list-none tw:flex tw:flex-col tw:gap-1">
        {functions.map((name) => (
          <li key={name} class="tw:flex tw:items-baseline tw:gap-2">
            <span class="tw:text-[.72rem] tw:text-muted tw:w-14 tw:flex-none">Lambda</span>
            <a href={pageRoute("lambda_functions", "function", name)} class="tw:font-mono tw:text-[.78rem]">
              {name}
            </a>
          </li>
        ))}
        {children.map((name) => (
          <li key={name} class="tw:flex tw:items-baseline tw:gap-2">
            <span class="tw:text-[.72rem] tw:text-muted tw:w-14 tw:flex-none">Workflow</span>
            <a href={machinePage(machineName(name), "", page.days)} class="tw:font-mono tw:text-[.78rem]">
              {machineName(name)}
            </a>
          </li>
        ))}
      </ul>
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
