/**
 * The Overview's side column: what starts the job, why its runs failed (each cause with Glue's own words behind it and
 * its newest run a click away), and what the window's runs cost as one bar of good and wasted money.
 */

import { Fragment } from "preact";
import type { JobCause, JobPage } from "../../api/glue";
import { changedAgo } from "../../lib/ago";
import { monthlyMoney } from "../../lib/functionList";
import { jobPage, RUNS_TAB, runPage } from "../../lib/glue";
import { FL_STATUS, FL_STATUS_DOT } from "../listLook";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD } from "../look";
import { COST_BAR, COST_ROWS, GROW_RIGHT, partColour } from "../overview/Parts";

const SIDE_NOTE = "tw:mt-2 tw:mb-0 tw:text-muted tw:text-[.78rem] tw:leading-normal";
const ITEM = "tw:py-2 tw:[&+&]:border-t tw:[&+&]:border-line tw:text-[.84rem]";
const PERCENT = 100;
const FAILED_PART = "Runs that failed";

function Triggers({ page }: { page: JobPage }) {
  return (
    <section class={`${OV_PANEL} aa-gl-triggers ${OV_ENTER}`} style={{ "--aa-step": 5 }} aria-label="What starts it">
      <div class={OV_PANEL_HEAD}>
        <h2>What starts it</h2>
      </div>
      {page.triggers.length ? (
        <ul class="tw:m-0 tw:p-0 tw:list-none">
          {page.triggers.map((trigger) => (
            <li key={trigger.name} class={ITEM}>
              <div class="tw:flex tw:items-center tw:justify-between tw:gap-2">
                <span>{trigger.starts}</span>
                <span class={`${FL_STATUS} aa-tone-${trigger.tone}`}>
                  <span class={FL_STATUS_DOT} aria-hidden="true" />
                  {trigger.status}
                </span>
              </div>
              <span class="tw:text-muted tw:text-[.78rem]">
                {[trigger.name, trigger.workflow && `workflow ${trigger.workflow}`].filter(Boolean).join(" · ")}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p class={SIDE_NOTE}>
          No trigger in Glue: it's started by hand, or by something outside it, such as a Step Functions state machine
          or Airflow.
        </p>
      )}
    </section>
  );
}

function Cause({ page, cause, options }: { page: JobPage; cause: JobCause; options: Record<string, string> }) {
  const { name } = page.job;
  return (
    <li class={ITEM}>
      <a class="tw:font-medium" href={jobPage(name, RUNS_TAB, { ...options, show: "failed", cause: cause.kind })}>
        {cause.title}
      </a>
      <p class="tw:m-0 tw:mt-0.5 tw:text-muted tw:text-[.78rem]">
        {`${cause.runs} run${cause.runs === 1 ? "" : "s"} · ${monthlyMoney(cause.cost)} · last ${changedAgo(cause.newest.started)} · `}
        <a href={runPage(name, cause.newest.id)}>newest run</a>
      </p>
    </li>
  );
}

function Causes({ page, options }: { page: JobPage; options: Record<string, string> }) {
  if (!page.causes.length) return null;
  return (
    <section class={`${OV_PANEL} aa-gl-causes ${OV_ENTER}`} style={{ "--aa-step": 6 }} aria-label="Why runs failed">
      <div class={OV_PANEL_HEAD}>
        <h2>Why runs failed</h2>
      </div>
      <ul class="tw:m-0 tw:p-0 tw:list-none">
        {page.causes.map((cause) => (
          <Cause key={cause.newest.id} page={page} cause={cause} options={options} />
        ))}
      </ul>
    </section>
  );
}

function Cost({ page }: { page: JobPage }) {
  const { cost } = page.numbers;
  const colourOf = (label: string, index: number) => (label === FAILED_PART ? "var(--bad)" : partColour(index));
  return (
    <section class={`${OV_PANEL} aa-gl-cost ${OV_ENTER}`} style={{ "--aa-step": 7 }} aria-label="Cost">
      <div class={OV_PANEL_HEAD}>
        <h2>{`${monthlyMoney(cost)} in this window`}</h2>
        <span>estimate</span>
      </div>
      {cost > 0 ? (
        <>
          <div class={`${COST_BAR} ${GROW_RIGHT}`} aria-hidden="true">
            {page.cost.map((part, index) => (
              <i
                key={part.label}
                style={{ width: `${(part.amount / cost) * PERCENT}%`, background: colourOf(part.label, index) }}
              />
            ))}
          </div>
          <dl class={COST_ROWS}>
            {page.cost.map((part, index) => (
              <Fragment key={part.label}>
                <i style={{ background: colourOf(part.label, index) }} />
                <dt class="tw:text-[.8rem]">
                  {part.label}
                  <span class="tw:block tw:text-muted tw:text-[.74rem]">{part.basis}</span>
                </dt>
                <dd>{monthlyMoney(part.amount)}</dd>
              </Fragment>
            ))}
          </dl>
        </>
      ) : null}
      <p class={SIDE_NOTE}>{page.cost_note}</p>
    </section>
  );
}

export function JobSide({ page, options }: { page: JobPage; options: Record<string, string> }) {
  return (
    <aside class="aa-gl-side tw:sticky tw:top-4 tw:flex tw:flex-col tw:gap-4.5 tw:min-w-0">
      <Triggers page={page} />
      <Causes page={page} options={options} />
      <Cost page={page} />
    </aside>
  );
}
