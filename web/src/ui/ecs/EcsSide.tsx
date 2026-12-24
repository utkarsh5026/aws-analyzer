/**
 * The Overview's side column: the versions being run or given up on, each with how it's going, and what the service
 * costs a month as one bar of its parts.
 */

import { Fragment } from "preact";
import type { EcsPage } from "../../api/ecs";
import { changedAgo } from "../../lib/ago";
import { EVENTS_TAB, servicePage } from "../../lib/ecs";
import { monthlyMoney } from "../../lib/functionList";
import { FL_STATUS, FL_STATUS_DOT } from "../listLook";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD } from "../look";
import { COST_BAR, COST_ROWS, GROW_RIGHT, partColour } from "../overview/Parts";
import { DeploymentLine } from "./DeploymentLine";

const SIDE_NOTE = "tw:mt-2 tw:mb-0 tw:text-muted tw:text-[.78rem] tw:leading-normal";
const PERCENT = 100;

function Deployments({ page }: { page: EcsPage }) {
  return (
    <section class={`${OV_PANEL} aa-ecs-deployments ${OV_ENTER}`} style={{ "--aa-step": 6 }} aria-label="Deployments">
      <div class={OV_PANEL_HEAD}>
        <h2>Versions</h2>
        <a href={servicePage(page.service.ref, EVENTS_TAB, { days: page.days })}>Events</a>
      </div>
      <ul class="tw:m-0 tw:p-0 tw:list-none">
        {page.deployments.map((deployment) => (
          <li key={deployment.id} class="tw:py-2 tw:[&+&]:border-t tw:[&+&]:border-line">
            <div class="tw:flex tw:items-center tw:justify-between tw:gap-2">
              <code class="tw:text-[.8rem] tw:truncate" title={deployment.definition}>
                {deployment.definition}
              </code>
              <span class={`${FL_STATUS} aa-tone-${deployment.tone || "idle"}`}>
                <span class={FL_STATUS_DOT} aria-hidden="true" />
                {deployment.status}
              </span>
            </div>
            <DeploymentLine deployment={deployment} ago={changedAgo(deployment.created)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Cost({ page }: { page: EcsPage }) {
  const monthly = page.numbers.monthly;
  return (
    <section class={`${OV_PANEL} aa-ecs-cost ${OV_ENTER}`} style={{ "--aa-step": 7 }} aria-label="Cost">
      <div class={OV_PANEL_HEAD}>
        <h2>{monthly === null ? "Cost" : `${monthlyMoney(monthly)} a month`}</h2>
        <span>{monthly === null ? "" : "estimate"}</span>
      </div>
      {page.cost.length && monthly ? (
        <>
          <div class={`${COST_BAR} ${GROW_RIGHT}`} aria-hidden="true">
            {page.cost.map((part, index) => (
              <i
                key={part.label}
                style={{ width: `${(part.monthly / monthly) * PERCENT}%`, background: partColour(index) }}
              />
            ))}
          </div>
          <dl class={COST_ROWS}>
            {page.cost.map((part, index) => (
              <Fragment key={part.label}>
                <i style={{ background: partColour(index) }} />
                <dt class="tw:text-[.8rem]" title={part.basis}>
                  {part.label}
                </dt>
                <dd>{monthlyMoney(part.monthly)}</dd>
              </Fragment>
            ))}
          </dl>
        </>
      ) : null}
      <p class={SIDE_NOTE}>{page.cost_note}</p>
    </section>
  );
}

export function EcsSide({ page }: { page: EcsPage }) {
  return (
    <aside class="aa-ecs-side tw:sticky tw:top-4 tw:flex tw:flex-col tw:gap-4.5 tw:min-w-0">
      <Deployments page={page} />
      <Cost page={page} />
    </aside>
  );
}
